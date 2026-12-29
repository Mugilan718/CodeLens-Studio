import ts from "typescript";

type Resolution = { file?: string; alias?: boolean };
type Resolver = (file: string, specifier: string) => Resolution;

export type VirtualPath = Pick<
  typeof import("node:path").posix,
  "dirname" | "join" | "resolve" | "matchesGlob"
>;

export function createModuleResolver(
  sources: Map<string, string>,
  jsonFiles: Set<string>,
  readConfigSource: (file: string) => string | undefined,
  virtualPath: VirtualPath,
  notes: string[],
  checkBudget: () => void,
) {
  const configs = new Map<string, string>();
  const directories = new Set(["/"]);
  for (const file of [...sources.keys(), ...jsonFiles]) {
    for (
      let dir = virtualPath.dirname(file);
      !directories.has(dir);
      dir = virtualPath.dirname(dir)
    )
      directories.add(dir);
  }
  const cwd = () => "/";
  const host: ts.ModuleResolutionHost = {
    getCurrentDirectory: cwd,
    fileExists: (file) => sources.has(file),
    readFile: (file) => sources.get(file),
    directoryExists: (dir) => directories.has(dir),
    useCaseSensitiveFileNames: true,
  };
  let configBytes = 0;
  function readConfig(file: string) {
    checkBudget();
    if (configs.has(file)) return configs.get(file);
    if (
      !jsonFiles.has(file) ||
      configs.size >= 32 ||
      configBytes >= 1024 * 1024
    )
      return;
    try {
      const text = readConfigSource(file);
      if (text === undefined) return;
      const size = new TextEncoder().encode(text).length;
      if (size > 128 * 1024 || configBytes + size > 1024 * 1024) return;
      configBytes += size;
      configs.set(file, text);
      return text;
    } catch {
      return;
    }
  }
  const configHost: ts.ParseConfigHost = {
    ...host,
    useCaseSensitiveFileNames: true,
    fileExists: (file) => jsonFiles.has(file) || sources.has(file),
    readFile: readConfig,
    readDirectory(dir, extensions, excludes, includes) {
      function matches(file: string, pattern: string) {
        const absolute = virtualPath.resolve(dir, pattern);
        if (directories.has(absolute))
          return absolute === "/" || file.startsWith(absolute + "/");
        return virtualPath.matchesGlob(file, absolute);
      }
      const prefix = dir === "/" ? "/" : dir.replace(/\/$/, "") + "/";
      return [...sources.keys()].filter((file) => {
        checkBudget();
        return (
          file.startsWith(prefix) &&
          (!extensions || extensions.some((ext) => file.endsWith(ext))) &&
          (!includes || includes.some((pattern) => matches(file, pattern))) &&
          !excludes?.some((pattern) => matches(file, pattern))
        );
      });
    },
  };

  function makeResolver(options: ts.CompilerOptions = {}): Resolver {
    const compilerOptions: ts.CompilerOptions = {
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      module: ts.ModuleKind.ESNext,
      allowJs: true,
      baseUrl: options.baseUrl,
      paths: options.paths,
      pathsBasePath: options.pathsBasePath,
    };
    const cache = ts.createModuleResolutionCache(
      "/",
      (file) => file,
      compilerOptions,
    );
    const aliases = Object.keys(options.paths ?? {}).filter(
      (key) => key !== "*",
    );
    return (file, specifier) => {
      const found = ts.resolveModuleName(
        specifier,
        file,
        compilerOptions,
        host,
        cache,
      ).resolvedModule?.resolvedFileName;
      if (found && sources.has(found)) return { file: found };
      if (specifier.startsWith(".")) {
        // Preserve previously supported extensionless imports of module files.
        const base = virtualPath.join(virtualPath.dirname(file), specifier);
        const fallback = [".mjs", ".cjs", ".mts", ".cts"]
          .flatMap((ext) => [base + ext, base + "/index" + ext])
          .find((candidate) => sources.has(candidate));
        if (fallback) return { file: fallback };
      }
      const alias = aliases.some((key) => {
        const star = key.indexOf("*");
        if (star === -1) return key === specifier;
        const prefix = key.slice(0, star);
        const suffix = key.slice(star + 1);
        return (
          specifier.length >= prefix.length + suffix.length &&
          specifier.startsWith(prefix) &&
          specifier.endsWith(suffix)
        );
      });
      return { alias };
    };
  }

  const defaults = makeResolver();
  const perFile = new Map<string, Resolver>();
  const visited = new Set<string>();
  const inherited = new Map<string, ts.ExtendedConfigCacheEntry>();
  function loadConfig(file: string) {
    if (visited.has(file) || visited.size >= 32) return;
    visited.add(file);
    const { config, error } = ts.readConfigFile(file, readConfig);
    if (error) {
      notes.push(
        file.slice(1) + " could not be read as a local TypeScript config",
      );
      return;
    }
    const parsed = ts.parseJsonConfigFileContent(
      config,
      configHost,
      virtualPath.dirname(file),
      { allowJs: true },
      file,
      undefined,
      undefined,
      inherited,
    );
    for (const diagnostic of parsed.errors)
      if (diagnostic.code !== 18003)
        notes.push(
          file.slice(1) +
            " · " +
            ts.flattenDiagnosticMessageText(diagnostic.messageText, " "),
        );
    for (const reference of parsed.projectReferences ?? [])
      loadConfig(ts.resolveProjectReferencePath(reference));
    const resolver = makeResolver(parsed.options);
    for (const source of parsed.fileNames)
      if (sources.has(source) && !perFile.has(source))
        perFile.set(source, resolver);
  }
  const config = ["/tsconfig.json", "/jsconfig.json"].find((file) =>
    jsonFiles.has(file),
  );
  if (config) loadConfig(config);

  return {
    configs,
    resolve: (file: string, specifier: string) =>
      (perFile.get(file) ?? defaults)(file, specifier),
  };
}
