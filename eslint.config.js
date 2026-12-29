import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", ".data-test-*/**", ".data/**"] },
  ...ts.configs.recommended,
];
