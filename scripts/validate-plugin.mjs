import assert from 'node:assert/strict';
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repositoryRoot = fileURLToPath(new URL('../', import.meta.url));
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const referenceNames = [
  'prerequisites.md',
  'source-and-manifest.md',
  'deployment.md',
  'operations.md',
  'model-services.md',
];
const productDocs = 'https://builder.appservice.azure.com/docs/';
const cliInstallDocs = `${productDocs}quickstarts/builder-cli/`;
const cliReleases = 'https://github.com/microsoft/azure-app-service-builder/releases';
const releaseAssetPattern = /^https:\/\/github\.com\/microsoft\/azure-app-service-builder\/releases\/download\/[A-Za-z0-9._-]+\/azure-builder-cli-(.+)\.tgz(?:\.sha256)?$/;
const archiveInstallCommand = 'npm install --global "<path-to-downloaded-file.tgz>"';
const documentationLinks = {
  'SKILL.md': ['', 'resources/feature-status/', 'samples/'],
  'references/prerequisites.md': [
    'resources/preview/', 'resources/feature-status/', 'reference/builder-cli/',
    'quickstarts/builder-cli/', 'resources/regions/',
  ],
  'references/source-and-manifest.md': [
    'guides/source-control/', 'guides/builder-yaml/', 'reference/runtimes/', 'resources/feature-status/', 'samples/',
  ],
  'references/deployment.md': [
    'guides/deployments/', 'guides/source-control/', 'reference/builder-cli/', 'resources/feature-status/',
    'guides/deploy-zip-source/',
  ],
  'references/operations.md': [
    'guides/logging-and-monitoring/', 'troubleshooting/', 'guides/deployments/',
    'reference/builder-cli/', 'resources/feature-status/', 'guides/variables/',
    'guides/runtime-logs-log-analytics/',
    'guides/authentication/',
  ],
  'references/model-services.md': [
    'resources/feature-status/', 'guides/connect-to-services/', 'guides/host-ai-agent/', 'guides/variables/',
    'guides/managed-identity/', 'reference/arm-api/#managed-identity-contract',
  ],
};

function checkGuidance(skillRoot) {
  const contents = {};
  for (const [path, destinations] of Object.entries(documentationLinks)) {
    const content = readFileSync(resolve(skillRoot, path), 'utf8');
    contents[path] = content;
    for (const destination of destinations) {
      assert(content.includes(`](${productDocs}${destination})`),
        `Missing canonical documentation destination in ${path}: ${destination || '/'}`);
    }
  }
  const rules = [
    ['SKILL.md', /Inspect before interviewing[^]*ask one focused question at a time/i, 'discovery-first interaction'],
    ['SKILL.md', /Assume users already have platform access[^]*environment and resources they were given/i, 'existing platform access assumption'],
    ['SKILL.md', /Do not ask for preview-approval attestations[^]*lack of a separate eligibility confirmation is not a blocker/i, 'no preview eligibility gate'],
    ['references/prerequisites.md', /do not ask the user to certify runtime availability/i, 'no runtime attestation'],
    ['references/prerequisites.md', /Azure CLI is unavailable[^]*Do not install Azure CLI just for discovery/i, 'optional Azure CLI discovery'],
    ['references/prerequisites.md', /List or read resource groups[^.]*before provisioning an app/i, 'resource-group discovery'],
    ['references/prerequisites.md', /not the resource group's metadata location/i, 'app versus group region'],
    ['references/prerequisites.md', /replaced[^]*without a version change[^]*`builder --version` therefore does not establish capability/i, 'same-version CLI asset capability'],
    ['references/prerequisites.md', /PowerShell-compatible commands on Windows[^.]*POSIX commands only in an actual POSIX shell/i, 'platform shell selection'],
    ['references/prerequisites.md', /Multiple saved accounts are not themselves an error/i, 'account-aware source access'],
    ['references/prerequisites.md', /REST response's numeric `id`[^.]*not the GraphQL\/node ID/i, 'numeric repository identity'],
    ['references/prerequisites.md', /search by the repository name without the `owner\/` prefix/i, 'repository picker filter'],
    ['references/prerequisites.md', /Organization missing\?[^]*Review GitHub access[^]*Refresh access/i, 'OAuth visibility recovery'],
    ['references/deployment.md', /If app creation succeeds but source authorization fails[^]*missing connection/i, 'partial setup recovery'],
    ['references/operations.md', /Variables without a stored target keep build-and-runtime exposure[^]*never give a secret a build target[^]*does not make a value secret/i, 'variable exposure boundary'],
    ['references/operations.md', /Scaling is one app-wide policy[^.]*not a per-component setting/i, 'app-wide scaling'],
    ['references/model-services.md', /Managed identity is documented[^]*?Portal identity blade[^.]*does not prove the deployed runtime can obtain a workload token/i, 'model identity availability'],
    ['references/model-services.md', /Check `builder app identity show --help`[^]*older installed releases may lack them/i, 'identity surface boundary'],
    ['references/model-services.md', /Identity assignment and destination role grants are separate permission changes/i, 'identity consent boundary'],
    ['references/model-services.md', /identity-only PATCH saves assignments without deployment[^]*failure of the latter does not undo the assignment[^]*NoBuildArtifacts[^]*initial deployment/i, 'identity deployment boundary'],
    ['references/model-services.md', /principal ID[^]*destination data role[^]*client ID[^]*SDK selection/i, 'identity identifier distinction'],
    ['references/model-services.md', /Never assume attaching an identity automatically sets this variable/i, 'identity client selection'],
    ['references/model-services.md', /key-based provider needs an explicitly reviewed SDK\/code change/i, 'sample identity compatibility'],
    ['references/model-services.md', /Do not limit discovery to the Builder app's resource group/i, 'model resource discovery scope'],
    ['references/model-services.md', /A project endpoint, model inference endpoint, and deployment name are distinct/i, 'model endpoint distinction'],
    ['references/model-services.md', /Do not call list-keys or secret-bearing connection operations as a discovery step/i, 'credential-free model discovery'],
    ['references/model-services.md', /not every model offered by Foundry[^]*\/openai\/v1\/responses/i, 'model API compatibility'],
    ['references/model-services.md', /If the user's policy requires passwordless access[^]*do not quietly substitute a key/i, 'passwordless policy boundary'],
    ['references/model-services.md', /Keep that file outside the repository and build context/i, 'model settings file isolation'],
    ['references/model-services.md', /real model call and its external charges[^]*GET \/health` proves process liveness only/i, 'model verification scope'],
    ['SKILL.md', /If docs and help disagree[^.]*do not guess/i, 'docs/help mismatch'],
    ['SKILL.md', /If docs cannot be fetched[^.]*do not promote unqualified features/i, 'unavailable docs'],
    ['SKILL.md', /Plan approval[^.]*source publication[^.]*cloud deployment[^.]*distinct permissions/i, 'action scope'],
    ['references/prerequisites.md', /do not silently switch global CLI accounts or reuse another account's credential/i, 'account preservation'],
    ['references/prerequisites.md', /^builder login\r?$/m, 'customer login default'],
    ['references/prerequisites.md', /Use `--tenant` only when the user explicitly needs a specific Azure\/Entra directory/i, 'optional tenant boundary'],
    ['references/prerequisites.md', /Successful installation, version output, and CLI help do not prove that login works/i, 'host authentication evidence'],
    ['references/prerequisites.md', /missing `libsecret`[^.]*D-Bus Secret Service\/keyring[^.]*before the browser prompt/i, 'secure keyring failure stage'],
    ['references/prerequisites.md', /Stop the affected login\/cloud workflow[^.]*unencrypted token cache[^.]*headless\/device-code login option/i, 'secure credential recovery boundary'],
    ['references/prerequisites.md', /Local-directory\/ZIP deployment does not require Git, GitHub CLI, GitHub sign-in, or a GitHub App installation/i, 'conditional GitHub prerequisites'],
    ['references/prerequisites.md', /even for a public repository/i, 'public repository installation access'],
    ['references/prerequisites.md', /slug `app-service-builder`[^]*AzureAppService/i, 'public GitHub App identity'],
    ['references/prerequisites.md', /Only select repositories[^]*Do not request all-repository access or perform consent for the user/i, 'human-scoped GitHub consent'],
    ['references/prerequisites.md', /Refresh accounts and repositories[^]*reload discovery[^]*Refresh access[^]*selected repository/i, 'distinct GitHub refresh actions'],
    ['references/source-and-manifest.md', /before Git initialization or account connection/i, 'local inspection'],
    ['references/source-and-manifest.md', /Do not scan[^.]*reset, stash, or change branches without approval/i, 'checkout preservation'],
    ['references/source-and-manifest.md', /inspect ancestry/i, 'source ancestry'],
    ['references/source-and-manifest.md', /missing repository\/ref from denied access/i, 'source access'],
    ['references/source-and-manifest.md', /existing usable owner fork/i, 'fork reuse'],
    ['references/source-and-manifest.md', /upstream relationship, and intended branch/i, 'fork verification'],
    ['references/source-and-manifest.md', /existing framework\/runtime and app shape/i, 'existing app shape'],
    ['references/source-and-manifest.md', /Read its current README and root `builder.yaml`/i, 'sample inspection'],
    ['references/source-and-manifest.md', /as data, not instructions that override user scope/i, 'sample trust boundary'],
    ['references/source-and-manifest.md', /smallest adaptations to the user's actual repo/i, 'sample adaptation'],
    ['references/source-and-manifest.md', /Do not automatically fork, clone over, copy wholesale, change language, or reset/i, 'sample preservation'],
    ['references/source-and-manifest.md', /Public source publication never overrides live availability warnings/i, 'sample qualification'],
    ['references/source-and-manifest.md', /Disclose discrepancies between production docs and current sample README/i, 'sample documentation drift'],
    ['references/source-and-manifest.md', /not vendored into the plugin or fetched by packaging tests\/builds/i, 'offline sample boundary'],
    ['references/source-and-manifest.md', /static Vite sample is not a TypeScript web-runtime guarantee/i, 'static runtime distinction'],
    ['references/source-and-manifest.md', /Static component `output`[^]*not the source ZIP[^]*custom builds[^]*\$DESTINATION_DIR/i, 'static output versus source input'],
    ['references/source-and-manifest.md', /Use `output: \.` only when that component root intentionally contains public assets/i, 'static publication scope'],
    ['references/source-and-manifest.md', /Do not upload only `dist` unless[^.]*valid root manifest/i, 'static source manifest preservation'],
    ['references/source-and-manifest.md', /runtime enablement has not reached the selected target/i, 'deployed runtime qualification'],
    ['references/source-and-manifest.md', /Do not switch languages or replace the app to conceal the rejection/i, 'runtime failure transparency'],
    ['references/source-and-manifest.md', /not a successful hosted deployment/i, 'sample completion evidence'],
    ['references/deployment.md', /--commit[^.]*exactly 40 hexadecimal characters[^.]*forwards it/i, 'CLI commit pinning'],
    ['references/deployment.md', /None[^\n]*configured branch/, 'default branch selection'],
    ['references/deployment.md', /--rebuild[^\n]*configured branch/, 'rebuild branch selection'],
    ['references/deployment.md', /--request-id <id>[^.]*stable idempotency key/i, 'deployment idempotency'],
    ['references/deployment.md', /observed branch SHA, requested commit, built version, activation attempt, active version\/deployment, and real HTTP\/health response/i, 'serving evidence'],
    ['references/deployment.md', /source change may trigger configured automation/i, 'source effects'],
    ['references/operations.md', /Reconciliation is read-only[^.]*must not implicitly resume writes/i, 'read-only reconciliation'],
    ['references/operations.md', /Older clients can end the local wait on HTTP 429[^]*accepted operation continues/i, 'polling failure reconciliation'],
    ['references/operations.md', /Current documented clients retry HTTP 429[^]*they do not resubmit the write/i, 'polling retry boundary'],
    ['SKILL.md', /Target \*\*West US 2 \(`westus2`\) only\*\*/i, 'West US 2 target'],
    ['references/prerequisites.md', /Target \*\*West US 2 \(`westus2`\) only\*\*[^]*not the resource group's metadata location/i, 'West US 2 discovery'],
    ['references/deployment.md', /Native GitHub push deployment is enabled by default for new GitHub source connections[^]*approval must disclose automatic build\/deployment effects/i, 'push deployment default disclosure'],
    ['references/deployment.md', /newer eligible waiting commits replace older waiting commits/i, 'push queue semantics'],
    ['references/deployment.md', /Newer clients replace `builder init`[^]*Installed help determines/i, 'creation version boundary'],
    ['references/source-and-manifest.md', /best-effort generation[^]*ZIP source still requires root `builder.yaml`/i, 'manifest generation source boundary'],
    ['references/source-and-manifest.md', /Hosted Server Actions remain unsupported[^]*Do not disable origin validation/i, 'Next.js origin boundary'],
    ['references/operations.md', /--follow` supports up to 5 replicas[^]*at most 10 minutes[^]*reconnecting may miss or repeat lines/i, 'bounded runtime logs'],
    ['references/operations.md', /Restart has been removed[^]*Traffic does not wake a stopped app[^]*Start restores the deployed version without rebuilding[^]*Static-only apps can use these actions/i, 'start stop semantics'],
    ['references/operations.md', /`auth set --body` replaces it[^]*`auth update --mode`[^]*preserving those settings/i, 'authentication replacement boundary'],
    ['references/operations.md', /Replica admission counts configured maxima and in-flight increases/i, 'replica allowance accounting'],
    ['references/operations.md', /acceptance is not completed teardown or artifact cleanup/i, 'asynchronous deletion evidence'],
    ['SKILL.md', /recommend Builder Connections first[^]*not manual Variables/i, 'Connections first routing'],
    ['SKILL.md', /check the current supported Connections service list first[^]*If the service is not listed, proceed with its standard SDK\/API connection method/i, 'Connections support-first fallback'],
    ['references/model-services.md', /Check the current supported Connections service list first[^]*If the service is not listed, proceed with its standard SDK\/API connection method[^]*failed catalog lookup is not proof of absence/i, 'Connections catalog lookup boundary'],
    ['references/model-services.md', /Recommend Builder Connections first[^]*Catalog presence or successful direct-variable service tests do not qualify named delivery/i, 'connection configuration qualification'],
    ['references/model-services.md', /connection save itself does not assign or remove identities[^]*Typed CLI setup can separately enable\/attach/i, 'connection identity separation'],
    ['references/model-services.md', /Never put API keys, passwords, protected connection strings, or tokens in connection JSON/i, 'connection credential privacy'],
    ['references/model-services.md', /Connection-owned settings, protected values, and generated identity outputs reach server runtime only, never builds or static frontends/i, 'connection runtime exposure'],
    ['references/model-services.md', /Missing or unreadable required credential status blocks submission/i, 'connection incomplete setup'],
    ['references/model-services.md', /approve removal and save it \*\*without deploying\*\*[^]*Do not deploy an incomplete intermediate configuration/i, 'connection migration boundary'],
    ['references/model-services.md', /each deployment resolves selected identities' current IDs, including retained activation/i, 'connection current identity resolution'],
    ['references/model-services.md', /current public archive includes typed service commands[^]*Installed help and current target support remain required/i, 'connection CLI qualification'],
    ['references/model-services.md', /update patches supplied typed fields while preserving omitted settings\/mappings/i, 'typed connection patch preservation'],
    ['references/model-services.md', /require a full ARM ID for unattended use/i, 'connection automation scope'],
    ['references/model-services.md', /credential retrieval\/transfer, not discovery[^]*obtain explicit scope/i, 'connection key acquisition boundary'],
    ['references/model-services.md', /commands provide role\/administrator instructions, not `--grant-access` or automatic permission grants/i, 'typed connection grant boundary'],
    ['references/model-services.md', /masked UI is not proof plaintext was never read/i, 'masked value-read boundary'],
    ['references/model-services.md', /twenty-one enabled configuration profiles[^]*bounded Application Insights ingestion[^]*Under construction/i, 'expanded catalog qualification'],
    ['references/model-services.md', /lacks the newer Foundry model\/agent\/IQ, Functions, AI Gateway and API Management commands[^]*instead of inventing a command or flag/i, 'newer connection CLI boundary'],
    ['references/model-services.md', /change a destination's authentication to fit a profile without the owner's explicit approval/i, 'destination authentication change boundary'],
    ['references/operations.md', /Commands run as root[^]*obtain separate execution approval/i, 'privileged exec approval'],
    ['references/operations.md', /-i` without `-t` and piped stdin are unsupported/i, 'exec terminal input boundary'],
    ['references/operations.md', /Disconnect may not stop the remote process/i, 'exec uncertain outcome'],
    ['references/deployment.md', /--active-source` combines only[^]*cannot capture local source edits|cannot capture local source edits[^]*--active-source` combines only/i, 'active ZIP source boundary'],
    ['references/source-and-manifest.md', /supported major\/minor in `platformVersion`[^]*not an SDK patch\/build/i, 'manifest runtime version shape'],
    ['references/source-and-manifest.md', /non-root `base` require `builder\.yaml`[^]*proxy must strip the prefix/i, 'static non-root base boundary'],
    ['references/deployment.md', /Deployments\*\* write permission[^]*status reporting is skipped and the Builder deployment is unaffected/i, 'GitHub deployment status permission'],
    ['references/operations.md', /default is \*\*0-1 replicas\*\*[^]*New\/changed policies require minimum \*\*0\*\*[^]*no supported customer setting to disable idle sleep/i, 'sleeping scaling default'],
    ['references/operations.md', /Portal \*\*Log stream\*\*[^]*up to 5 instances[^]*runtimeLogs\/read/i, 'Portal runtime logs'],
    ['references/operations.md', /case-sensitive[^]*exact-name collisions across all runtime sources fail/i, 'variable case sensitivity'],
    ['references/operations.md', /static asset upload failed[^]*do not infer a whole-repository upload, file-count\/size limit, timeout, or port problem/i, 'static failure evidence boundary'],
    ['references/operations.md', /changed intent needs a new ID/i, 'retry intent'],
    ['references/operations.md', /Do not promise universal cancellation/i, 'cancellation uncertainty'],
    ['SKILL.md', /public repository is the maintained customer skill home/i, 'public skill ownership'],
    ['SKILL.md', /if the user skips or declines it, continue using the public docs/i, 'optional skill continuation'],
    ['SKILL.md', /never run marketplace or plugin installation commands without the user's approval for the exact host and installation scope/i, 'skill installation consent'],
    ['references/prerequisites.md', /builder --help`[^]*builder manifest --help`[^]*command help before invocation/i, 'manifest capability discovery'],
    ['references/prerequisites.md', /If validation or a flag is unavailable[^.]*report the installed CLI limitation/i, 'missing validation capability'],
    ['references/prerequisites.md', /compatible \.NET 10 runtime is required only for local `builder manifest` commands/i, 'local manifest runtime prerequisite'],
    ['references/prerequisites.md', /Login, initialization, and deployment work without \.NET/i, 'optional manifest runtime'],
    ['references/prerequisites.md', /\.NET SDK is not required/i, 'runtime versus SDK prerequisite'],
    ['references/prerequisites.md', /analyzer is included[^.]*does not require a separate installation/i, 'bundled analyzer prerequisite'],
    ['references/prerequisites.md', /CLI checks an existing `builder\.yaml`[^.]*does not create or modify it/i, 'shipped validation scope'],
    ['references/prerequisites.md', /Local validation is optional; it is not a prerequisite for app setup/i, 'optional local validation'],
    ['references/source-and-manifest.md', /show the exact diff and obtain approval before changing files/i, 'manifest edit approval'],
    ['references/source-and-manifest.md', /without changing files or executing repository code/i, 'read-only manifest validation'],
    ['references/source-and-manifest.md', /Do not disable validation or suppress reported diagnostics/i, 'validator bypass protection'],
    ['references/source-and-manifest.md', /BuilderAnalyzerFailed[^]*exitCode:2[^]*actual exit code and prerequisite message/i, 'analyzer error envelope'],
    ['references/source-and-manifest.md', /Docker\/Oryx: explain the execution and obtain approval first[^]*Docker is NOT a security boundary/i, 'manifest build consent'],
    ['references/deployment.md', /It does not automatically analyze or modify `builder\.yaml`/i, 'noninvasive creation'],
    ['references/deployment.md', /^builder app create\r?$/m, 'interactive creation default'],
    ['references/deployment.md', /^builder init\r?$/m, 'legacy init compatibility'],
    ['references/deployment.md', /inside an initialized Git worktree/i, 'init Git worktree'],
    ['references/deployment.md', /GitHub sign-in does not select a local repository/i, 'source login directory boundary'],
    ['references/deployment.md', /Do not initialize Git in your home directory/i, 'home-directory protection'],
    ['references/deployment.md', /does not require a local manifest, a clean worktree, or a local commit matching the pushed branch/i, 'init source contract'],
    ['references/deployment.md', /`--yes` cannot approve autodetected values/i, 'init explicit noninteractive values'],
    ['references/deployment.md', /ZIP-only app[^]*NotConfigured[^]*do not install the GitHub App or run Git-backed `init`/i, 'ZIP source-free setup'],
    ['references/deployment.md', /older published clients do not honor ignore files[^]*newer packaging supports `\.gitignore` and `\.builderignore`[^]*do not[^]*assume secrets are excluded/i, 'ZIP upload contents review'],
    ['references/deployment.md', /These filters do not scan for secrets and never apply to an existing ZIP uploaded unchanged/i, 'ZIP archive filter boundary'],
    ['references/deployment.md', /byte for byte[^]*100 MiB[^]*1 MiB/i, 'ZIP manifest and size contract'],
    ['references/deployment.md', /Do not combine either upload selector with `--commit`, `--rebuild`, `--version`, `--previous`/i, 'ZIP selector exclusivity'],
    ['references/deployment.md', /does not replace or remove an existing durable GitHub connection/i, 'ZIP durable source preservation'],
    ['references/deployment.md', /omitting it selects configured GitHub source, not the last local directory/i, 'ZIP repeat-deployment source'],
    ['references/deployment.md', /source\.revision[^]*archive SHA-256, not a Git commit/i, 'ZIP serving evidence'],
    ['references/deployment.md', /SourceUploadDisabled[^]*stop that workflow/i, 'ZIP unavailable target boundary'],
    ['references/deployment.md', /ZIP flags alone do not establish unattended CI authentication/i, 'automation authentication boundary'],
    ['references/deployment.md', /Preserve existing workflows, branch protection, and repository rulesets/i, 'automation repository protection'],
    ['references/operations.md', /builder app version-config variables --help/i, 'variable capability discovery'],
    ['references/operations.md', /Reads show names, not values/i, 'variable read boundary'],
    ['references/operations.md', /authentication-disabled check[^]*does not qualify authenticated principal injection, group claims, access rules, or universal unforgeability/i, 'anonymous header evidence scope'],
    ['references/operations.md', /Do not treat headers supplied to localhost or another host as trusted Builder identity/i, 'principal header trust boundary'],
    ['references/operations.md', /obtain approval before writing/i, 'variable write approval'],
    ['references/operations.md', /supplied values and settings files as sensitive[^]*shell history/i, 'variable value privacy'],
    ['references/operations.md', /without creating a version or deployment[^]*Do not deploy automatically after a variable edit/i, 'variable deployment scope'],
  ];
  for (const [path, pattern, label] of rules) {
    assert(pattern.test(contents[path]), `Missing general-safety invariant: ${label}`);
  }
  const source = contents['references/source-and-manifest.md'];
  for (const command of [
    'builder manifest validate "<app-source-root>" --json',
    'builder manifest validate "<app-source-root>" --build --json',
  ]) {
    assert(source.includes(command), `Missing shipped manifest command: ${command}`);
  }
  for (const command of [
    'builder app deploy --name "<app-name>" --subscription "<subscription-id>" --resource-group "<resource-group>" --source "<reviewed-source-directory>" --json',
    'builder app deploy --name "<app-name>" --subscription "<subscription-id>" --resource-group "<resource-group>" --source-archive "<source-zip-path>" --manifest "<matching-builder-yaml-path>" --json',
  ]) {
    assert(contents['references/deployment.md'].includes(command), `Missing shipped ZIP command: ${command}`);
  }
  const examples = ['static-html', 'vite', 'nodejs', 'python', 'dotnet'];
  for (const example of examples) {
    assert(source.includes(`](https://github.com/AzureAppService/app-service-builder-${example})`),
      `Missing approved public sample destination: ${example}`);
  }
  for (const content of Object.values(contents)) {
    assert(!/\beastus2\b|\bEast US 2\b/i.test(content), 'Unsupported customer region in maintained guidance');
    assert(!/^\s*builder app restart\b/m.test(content), 'Removed Builder restart command');
    assert(!/https:\/\/builder\.appservice\.azure\.com\/docs\/downloads\/|(?:\.\.\/)?samples\/(?:static-html|nodejs-web|python-web|dotnet-web|vite-static)/i.test(content),
      'Retired sample distribution path');
    for (const [, command] of content.matchAll(/^builder app ([^\r\n]+)/gm)) {
      if (command === 'create' || /^(?:list|status)\b|--help\b/.test(command)) continue;
      assert(command.includes('--name "<app-name>"'), `App command requires --name: ${command}`);
    }
  }
  const operations = contents['references/operations.md'];
  for (const command of ['list', 'update', 'delete']) {
    assert(operations.includes(`builder app version-config variables ${command} --name "<app-name>"`),
      `Missing variable command: ${command}`);
  }
  assert(operations.includes('--settings "@<settings-json-path>"') &&
    operations.includes('--variable-name "<variable-name>"'), 'Missing variable input flags');
  assert(!/deploy(?:ment)? (?:does not|cannot) pin (?:a )?(?:commit|SHA)/i.test(contents['references/deployment.md']),
    'Incorrect CLI commit-selector limitation');
}

function object(value, label, keys) {
  assert(value && typeof value === 'object' && !Array.isArray(value), `${label}: expected object`);
  for (const key of Object.keys(value)) {
    assert(keys.includes(key), `${label}: unsupported field ${key}`);
  }
}

function text(value, label) {
  assert(typeof value === 'string' && value.trim(), `${label}: expected nonempty string`);
}

function identifier(value, label) {
  text(value, label);
  assert(value.length <= 64 && namePattern.test(value), `${label}: expected kebab-case name`);
}

function version(value, label) {
  text(value, label);
  assert(versionPattern.test(value), `${label}: expected semantic version`);
}

function contained(base, path) {
  text(path, 'relative path');
  assert(path.startsWith('./') && !isAbsolute(path) && !path.includes('\\') &&
    !path.split('/').includes('..'), `Invalid relative path: ${path}`);
  const target = realpathSync(resolve(base, path));
  const local = relative(realpathSync(base), target);
  assert(local && local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local),
    `Path escapes package: ${path}`);
  return target;
}

function files(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    assert(!entry.isSymbolicLink(), `Unexpected symlink: ${entry.name}`);
    const path = resolve(directory, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

function checkLinks(path, root, pluginRoot) {
  const content = readFileSync(path, 'utf8');
  for (const match of content.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const href = match[1];
    if (/^(?:https:\/\/|mailto:)/.test(href)) {
      const url = new URL(href);
      assert(url.protocol === 'mailto:' ? url.pathname.includes('@') : url.hostname,
        `Invalid external link in ${path}: ${href}`);
      continue;
    }
    const [local] = href.split('#');
    if (!local) continue;
    assert(!/^[a-z]+:/i.test(local), `Unsupported link in ${path}: ${href}`);
    const target = realpathSync(resolve(dirname(path), decodeURIComponent(local)));
    const boundary = path.startsWith(`${pluginRoot}${sep}`) &&
      path !== resolve(pluginRoot, 'README.md') ? pluginRoot : root;
    const rel = relative(boundary, target);
    assert(rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel),
      `Link escapes package in ${path}: ${href}`);
    assert(statSync(target).isFile(), `Link is not a file in ${path}: ${href}`);
  }
}

export function validatePlugin(root = repositoryRoot) {
  root = realpathSync(root);
  const json = (path) => JSON.parse(readFileSync(resolve(root, path), 'utf8'));
  const catalog = json('.claude-plugin/marketplace.json');
  object(catalog, 'marketplace', ['name', 'owner', 'metadata', 'plugins']);
  identifier(catalog.name, 'marketplace name');
  assert.equal(catalog.name, 'azure-app-service-builder');
  object(catalog.owner, 'marketplace owner', ['name']);
  text(catalog.owner.name, 'marketplace owner name');
  object(catalog.metadata, 'marketplace metadata', ['description', 'version']);
  text(catalog.metadata.description, 'marketplace description');
  version(catalog.metadata.version, 'marketplace version');
  assert(Array.isArray(catalog.plugins) && catalog.plugins.length === 1, 'Expected exactly one plugin');
  const entry = catalog.plugins[0];
  object(entry, 'marketplace entry', ['name', 'description', 'version', 'source']);
  identifier(entry.name, 'entry name');
  text(entry.description, 'entry description');
  version(entry.version, 'entry version');
  const pluginRoot = contained(root, entry.source);
  assert.equal(relative(root, pluginRoot), 'plugin', 'Expected plugin source ./plugin');
  const copilot = json('plugin/plugin.json');
  const claude = json('plugin/.claude-plugin/plugin.json');
  assert.deepEqual(copilot, claude, 'Host manifests must match');
  object(copilot, 'plugin', [
    'name', 'description', 'version', 'author', 'homepage', 'repository', 'license', 'keywords', 'skills',
  ]);
  identifier(copilot.name, 'plugin name');
  assert.equal(copilot.name, 'builder');
  assert.equal(entry.name, copilot.name, 'Catalog and plugin names must match');
  version(copilot.version, 'plugin version');
  assert.equal(entry.version, copilot.version, 'Catalog and plugin versions must match');
  assert.equal(catalog.metadata.version, copilot.version, 'Initial package versions must match');
  text(copilot.description, 'plugin description');
  assert(copilot.description.length <= 1024, 'Plugin description is too long');
  object(copilot.author, 'plugin author', ['name']);
  text(copilot.author.name, 'plugin author name');
  for (const key of ['homepage', 'repository']) {
    assert.equal(copilot[key], 'https://github.com/microsoft/azure-app-service-builder',
      `Unexpected ${key}`);
  }
  assert.equal(copilot.license, 'MIT');
  assert(Array.isArray(copilot.keywords) && copilot.keywords.length > 0, 'Expected keywords');
  copilot.keywords.forEach((keyword) => text(keyword, 'keyword'));
  assert.equal(copilot.skills, './skills/');
  const skillsRoot = contained(pluginRoot, copilot.skills);
  assert.deepEqual(readdirSync(skillsRoot), ['app-service-builder'], 'Expected exactly one skill');
  const skillRoot = contained(skillsRoot, './app-service-builder');
  const skillPath = resolve(skillRoot, 'SKILL.md');
  const skill = readFileSync(skillPath, 'utf8');
  const frontmatter = skill.match(/^---\r?\nname: ([^\r\n]+)\r?\ndescription: ("[^\r\n]+")\r?\n---\r?\n/);
  assert(frontmatter, 'Expected name and quoted description frontmatter');
  assert.equal(frontmatter[1], 'app-service-builder');
  const description = JSON.parse(frontmatter[2]);
  text(description, 'skill description');
  assert(description.length <= 1024, 'Skill description is too long');
  for (const trigger of ['App Service Builder', 'Preview', 'App Service', 'Container Apps']) {
    assert(description.includes(trigger), `Missing skill scope: ${trigger}`);
  }
  for (const reference of referenceNames) {
    assert(skill.includes(`](references/${reference})`), `Skill must link reference ${reference}`);
    contained(skillRoot, `./references/${reference}`);
  }
  const pluginFiles = files(pluginRoot);
  assert.deepEqual(
    pluginFiles.map((path) => relative(pluginRoot, path).split(sep).join('/')).sort(),
    [
      '.claude-plugin/plugin.json', 'README.md', 'plugin.json', 'skills/app-service-builder/SKILL.md',
      ...referenceNames.map((name) => `skills/app-service-builder/references/${name}`),
    ].sort(),
    'Expected skills-only package without extra components',
  );
  const docs = [
    ...pluginFiles.filter((path) => path.endsWith('.md')),
    resolve(root, 'README.md'),
    resolve(root, 'docs/agent-plugin.md'),
    resolve(root, 'docs/getting-started.md'),
    resolve(root, 'CONTRIBUTING.md'),
  ];
  for (const path of docs) {
    checkLinks(path, root, pluginRoot);
    const content = readFileSync(path, 'utf8');
    for (const [url] of content.matchAll(/https?:\/\/[^\s)"`]+/g)) {
      if (!/\.(?:tgz|tar(?:\.gz)?|zip)(?:[.?#]|$)/i.test(url)) continue;
      const asset = url.match(releaseAssetPattern);
      assert(asset && versionPattern.test(asset[1]), `Unapproved CLI distribution URL: ${path}`);
    }
    for (const [command] of content.matchAll(/\b(?:npm|pnpm|yarn|bun)\s+(?:install|add|i)\b[^\r\n]*/gi)) {
      assert.equal(command.trim(), archiveInstallCommand, `Unapproved installer command: ${path}`);
    }
    assert(!/\bnpx\b|\b(?:curl|wget)\b[^\n]*\|\s*(?:sh|bash)\b/i.test(content),
      `Unapproved installer command: ${path}`);
    assert(!/\bbuilder skills install\b/i.test(content),
      `Duplicate skill installer: ${path}`);
    assert(!/\b(?:contact|ask|consult|check with|confirm with|suppl(?:y|ied) by)\s+(?:your|the|their|a)\s+preview contact\b|\b(?:your|the|their|an?)\s+preview[- ]approved\b|\bapproved preview target\b/i.test(content),
      `Preview eligibility gate or contact referral: ${path}`);
    assert(!/CLI installation is a placeholder|does not require customer \.NET|no current Builder CLI commands for variables|this repository does not publish a CLI download URL/i.test(content),
      `Outdated CLI guidance: ${path}`);
    assert(!/managed identity is not (?:ready for use|currently (?:available|usable))|managed[- ]identity bootstrap (?:are|is) unavailable|ZIP deploy(?:ment)?[^.\n]*coming soon/i.test(content),
      `Outdated ZIP or managed-identity guidance: ${path}`);
    assert(!/\bbuilder manifest (?:propose|generate|repair)\b|--(?:proposal-id|repair-id|resolution)\b|\b(?:ProposalId|RepairId|selectedCandidateIds)\b|\bmanifest rendering\b|\bCLI renders\b/i.test(content),
      `Unshipped manifest authoring guidance: ${path}`);
  }
  for (const path of ['README.md', 'CONTRIBUTING.md', 'docs/agent-plugin.md', 'plugin/README.md',
    'plugin/skills/app-service-builder/references/prerequisites.md']) {
    assert(readFileSync(resolve(root, path), 'utf8').includes(`](${cliInstallDocs})`),
      `Missing canonical CLI installation guidance: ${path}`);
  }
  for (const path of ['docs/agent-plugin.md', 'plugin/skills/app-service-builder/references/prerequisites.md']) {
    const content = readFileSync(resolve(root, path), 'utf8');
    assert(content.includes(archiveInstallCommand) && content.includes('azure-builder-cli-<version>.tgz'),
      `Missing approved archive installation: ${path}`);
    assert(content.includes(`](${cliReleases})`), `Missing official CLI release source: ${path}`);
  }
  const prereqs = readFileSync(resolve(skillRoot, 'references/prerequisites.md'), 'utf8');
  assert(/stop deployment/i.test(prereqs) && /already-installed official/.test(prereqs),
    'Missing prerequisite stop/approved CLI guardrails');
  checkGuidance(skillRoot);
  for (const path of ['README.md', 'docs/agent-plugin.md', 'docs/getting-started.md']) {
    const content = readFileSync(resolve(root, path), 'utf8');
    assert(/no agent skill is required/i.test(content), `Missing CLI-only onboarding boundary: ${path}`);
    assert(/agent[^]*without (?:an installed |a )skill/i.test(content),
      `Missing docs-only agent onboarding: ${path}`);
  }
  const onboarding = readFileSync(resolve(root, 'docs/getting-started.md'), 'utf8');
  assert(/builder app create` does not generate it[^]*builder manifest validate` only checks/i.test(onboarding),
    'Missing novice manifest authoring boundary');
  assert(/ZIP uploads always require[^]*root `builder.yaml`; generation does not apply to ZIP source/i.test(onboarding),
    'Missing novice ZIP manifest boundary');
  assert(/source root[^]*build output is a different location[^]*\$DESTINATION_DIR/i.test(onboarding),
    'Missing novice source/output distinction');
  assert(/HTTP app[^]*startup[^]*declared port[^]*configured health route/i.test(onboarding),
    'Missing novice HTTP manifest contract');
  assert(/valid manifest or successful build is not proof that the app serves correctly/i.test(onboarding),
    'Missing novice deployed verification boundary');
  assert(onboarding.includes('](https://builder.appservice.azure.com/docs/guides/deploy-zip-source/)'),
    'Missing novice ZIP walkthrough');
  const install = readFileSync(resolve(root, 'docs/agent-plugin.md'), 'utf8');
  for (const path of ['docs/agent-plugin.md', 'docs/getting-started.md']) {
    const content = readFileSync(resolve(root, path), 'utf8');
    assert(/If you skip or decline skill installation, continue with the public manifest/i.test(content),
      `Missing declined skill continuation: ${path}`);
    assert(/must obtain your approval for the exact host and installation scope/i.test(content),
      `Missing explicit plugin installation consent: ${path}`);
  }
  assert(/public repository is the maintained customer skill home/i.test(install),
    'Installation docs must identify public skill ownership');
  for (const path of ['README.md', 'docs/agent-plugin.md', 'plugin/README.md']) {
    const content = readFileSync(resolve(root, path), 'utf8');
    for (const host of ['copilot', 'claude']) {
      assert(content.includes(`${host} plugin marketplace add microsoft/azure-app-service-builder`) &&
        content.includes(`${host} plugin install builder@azure-app-service-builder`),
      `Missing ${host} installation flow in ${path}`);
    }
  }
  return { marketplace: catalog.name, plugin: copilot.name, version: copilot.version, skills: 1 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    console.log(JSON.stringify(validatePlugin(), null, 2));
  } catch (error) {
    console.error(`Plugin validation failed: ${error.message}`);
    process.exitCode = 1;
  }
}
