# Contributing to the OpenCost UI

Thanks for helping to improve the OpenCost UI. This repository follows the
[OpenCost contributing guide](https://github.com/opencost/opencost/blob/develop/CONTRIBUTING.md):
the community channels, code review standards and governance described there apply
here too. This file covers what is specific to the UI.

Questions are welcome in [#opencost](https://cloud-native.slack.com/archives/C03D56FPD4G)
on [CNCF Slack](https://slack.cncf.io/).

## Workflow

- [Fork](https://docs.github.com/en/get-started/quickstart/fork-a-repo) this repository and work on a branch in your fork.
- Open a pull request against `main` and fill in the pull request template.
- Link the issue that the pull request fixes, for example `Fixes #123`.

## Certificate of Origin (DCO)

By contributing to this project, you certify that your contribution was created in
whole or in part by you and that you have the right to submit it under the
project's open source license, as set out in the
[Developer Certificate of Origin](https://developercertificate.org/).

Every commit must carry a `Signed-off-by` line with the name and email address of
its author. `git commit -s` adds it:

```sh
git commit -s -m "fix: describe the change"
```

## Building

The Node.js version is set in [`.nvmrc`](.nvmrc). With [nvm](https://github.com/nvm-sh/nvm), run `nvm use`.

```sh
npm ci
npm run build          # new UI, output in build/client
npm run build:legacy   # legacy UI, output in build/client
```

`just build-local` runs both builds, the way CI does, and keeps the new UI in
`standard/client` because the legacy build overwrites `build/`.

To build the container image:

```sh
docker build -t opencost-ui:dev .
```

See the [README](README.md) for the image's build arguments and environment variables.

## Running locally

```sh
npm run dev      # new UI
npm run legacy   # legacy UI
```

The development server proxies `/model/*` to `http://localhost:9090` with the
`/model` prefix removed (see `vite.config.ts`). Forward the OpenCost API to that
port, for example:

```sh
kubectl -n opencost port-forward service/opencost 9090:9003
```

## Testing

Run these before you open a pull request:

```sh
npm test            # unit tests (vitest)
npm run typecheck   # React Router type generation and tsc
```

`npm run typecheck` currently fails on `main`; this is tracked in
[opencost-ui#330](https://github.com/opencost/opencost-ui/issues/330).

Add or update tests in `app/**/*.test.ts(x)` for new behaviour and bug fixes.
For changes to the Dockerfiles, nginx configuration or entrypoint, build the image
and check that the UI loads and can reach the API through `/model`.

## AI-assisted contributions

You may use AI tools, such as coding assistants and agents, to help with a
contribution. The
[OpenCost policy](https://github.com/opencost/opencost/blob/develop/CONTRIBUTING.md)
applies. In short:

- **Disclose it.** In the pull request description, say which tool you used and
  what it did, for example "wrote the tests" or "drafted the whole change". Add a
  trailer to each commit that a tool helped to write, for example
  `Assisted-by: <tool and model>` or `Co-authored-by: <tool> <email>`. Do not put
  links to AI sessions or conversations in commit messages or pull request
  descriptions.
- **You are accountable for the change.** You must understand every line of it,
  test it as described in [Testing](#testing), and answer review questions yourself.
- **The DCO sign-off is yours.** Only a person can certify the
  [Certificate of Origin](#certificate-of-origin-dco). The `Signed-off-by` line names
  you, the human author, and by signing off you certify the whole change, including
  the parts that a tool wrote. Do not add a sign-off that names a tool.

### Reviewing AI-assisted changes

Reviewers hold AI-assisted changes to the same standards as any other change. They
also check that:

- the pull request says how AI was used, and commits that a tool helped to write
  carry a trailer;
- the change stays within the scope of its issue, without unrelated edits;
- components, APIs, configuration options and dependencies that the change uses exist;
- tests exercise the new behaviour, and the testing described in the pull request
  was actually run;
- the author can explain the change when asked.
