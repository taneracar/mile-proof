// Shared Jest transform: TypeScript (ESM syntax, .ts import suffixes) to CommonJS via SWC.
module.exports = {
  '^.+\\.(t|j)sx?$': ['@swc/jest', { jsc: { parser: { syntax: 'typescript' }, target: 'es2022' }, module: { type: 'commonjs' } }],
};
