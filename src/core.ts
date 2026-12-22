/**
 * The parts of Kagger that do not need a browser, bundled for Node so the
 * command line can use the same parsing, linting and example generation as
 * the app. Built to dist/node/core.mjs.
 */
export { bundleExternalRefs } from '../shared/external-refs.mjs';
export { diffModels, renderChangelog, summarizeDiff, type Change, type DiffReport } from './lib/diff';
export { exampleFromSchema } from './lib/example';
export { BUILT_IN_RULES, checkLintConfig, lintSpec, summarize, type CustomRule, type LintConfig, type LintIssue, type LintReport, type Severity } from './lib/lint';
export { importFromText, type SavedRequest } from './lib/collection';
export { runCollection, type RunReport, type StepResult } from './lib/runner';
export { verifyServer, type VerifyReport, type VerifyResult } from './lib/verify';
export { createLocator, locate, type Position } from './lib/locate';
export { oauthTokenFor } from './lib/oauthCli';
export { proveWithKeyPair } from './lib/keypairRequest';
export { sendRequest } from './lib/request';
export { clientAssertion, contentDigest, dpopHeaders, dpopProof, importSigningKey, signatureHeaders, type SigningKey } from './lib/keypair';
export { mockResponse, type MockRequest, type MockResponse } from './lib/mock';
export { buildModel, parseSpec, parseText, type ApiModel, type Operation } from './lib/openapi';
