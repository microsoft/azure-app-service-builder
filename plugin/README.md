# App Service Builder agent plugin

The `builder` plugin provides the `app-service-builder` skill for GitHub Copilot CLI and Claude Code, for authorized **Preview development/test, not production** use.

Version 0.1.11 keeps **Builder Connections first** and **West US 2 only**. It reflects the expanded twenty-one-profile Connections catalog (newer Foundry model/agent/IQ, Function App, AI Gateway and API Management profiles), which the public CLI asset types only for the original eleven services, plus snapshot-based scale-to-zero resume, the default-identity variable flow, cookie `Origin` enforcement, runtime image servicing deployments, 30-day Builder-managed log retention, GitHub deployment-status reporting and its permission, and the Astro/Vite non-root `base` proxy requirement. The public CLI 0.0.1 release asset was replaced on November 25 and December 4, 2026 without a version change: the current asset includes ZIP ignore files, `--active-source`, `--wait-timeout`, per-variable build/runtime targets, app-wide scaling and a short deployment-admission retry, while earlier copies of the same version may not, so installed help, not `builder --version`, establishes capability. It also covers typed service commands, explicit identity assignment, missing-key acquisition boundaries, sample migrations, no implicit destination grants, privileged Console/exec, multi-replica log following, current-value viewing semantics and runtime version-pin rules. The [Connections workflow](skills/app-service-builder/references/model-services.md) keeps configuration support, hosted operation evidence and protected-mode verification distinct. Saved configuration and successful deployment still need real app/service checks; these are guidance changes, not new platform features.

## Install

Use your installed host's two-step marketplace installation.

### GitHub Copilot CLI

```shell
copilot plugin marketplace add microsoft/azure-app-service-builder
copilot plugin install builder@azure-app-service-builder
```

### Claude Code

```shell
claude plugin marketplace add microsoft/azure-app-service-builder
claude plugin install builder@azure-app-service-builder
```

This installs the agent plugin, not the Builder CLI. Obtain the portable `azure-builder-cli-<version>.tgz` archive from the [official CLI releases](https://github.com/microsoft/azure-app-service-builder/releases) and follow the [Builder CLI quickstart](https://builder.appservice.azure.com/docs/quickstarts/builder-cli/). Node.js 22 or later is required; the separate .NET runtime is only for local manifest commands, not login, initialization, or deployment. Customers do not need the .NET SDK. The skill starts with the platform environment and resources users already have; it checks actual tooling and access without asking them to prove eligibility.

CLI-only use does not require this plugin. An agent may follow public docs without a skill; installing CLI does not install agent instructions. For GitHub source, user authorization and human-reviewed GitHub App repository access are separate from Azure login. Local-directory/ZIP deployment needs neither GitHub sign-in nor GitHub App installation.

See the [full installation guide and readiness limits](../docs/agent-plugin.md), [canonical product documentation](https://builder.appservice.azure.com/docs/), and [skill instructions](skills/app-service-builder/SKILL.md).
