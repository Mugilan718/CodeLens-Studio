import ts from "typescript-eslint";
export default [
  { ignores: ["**/dist/**", ".data-test-*/**", ".data/**", "output/**"] },
  ...ts.configs.recommended,
];
