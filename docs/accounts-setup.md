# Accounts backend: owner setup

Done once, nothing to repeat: SAM CLI installed, stacks `dsa-bootstrap` (OIDC provider, deploy role
`dsa-github-deploy`, artifacts bucket `dsa-sam-artifacts-103258300679-ap-south-1`) and `dsa-cert` (the API certificate)
deployed in ap-south-1, session keys created in SSM, the OAuth apps and Google client created, all SSM parameters
stored, and the repo variable `AWS_DEPLOY_ROLE_ARN` set. Sections 1 to 4 below are kept as a record. What remains is
sections 5 to 7.

Setup for every command below:

```sh
export PATH="$HOME/.local/bin:$PATH"
export AWS_REGION=ap-south-1
```

## 1. GitHub OAuth Apps (two) (done once)

Create both at https://github.com/settings/developers (OAuth Apps, New OAuth App).

| App | Homepage URL | Authorization callback URL |
| --- | --- | --- |
| DSA Practise (prod) | `https://dsa.vjspranav.dev` | `https://dsa-api.vjspranav.dev/auth/github/callback` |
| DSA Practise (dev) | `http://localhost:5173` | `http://localhost:5173/api/auth/github/callback` |

On each app, click Generate a new client secret and keep the page open until step 3 is done.

## 2. Google OAuth client (done once)

1. Open https://console.cloud.google.com/apis/credentials in a project (create one if needed).
2. OAuth consent screen: User type External, set the app name and your support email, add scopes `openid`, `email`,
   `profile`, save. You can leave it in Testing and add yourself as a test user, or publish it.
3. Credentials, Create credentials, OAuth client ID, type Web application.
   - Authorized JavaScript origins: `https://dsa.vjspranav.dev` and `http://localhost:5173`
   - Authorized redirect URIs: `https://dsa-api.vjspranav.dev/auth/google/callback` and
     `http://localhost:5173/api/auth/google/callback`

## 3. Store ids and secrets in SSM (done once)

`read -s` keeps secrets out of shell history and the screen. Run each block, paste the value when prompted, press Enter.

```sh
# GitHub, prod app
aws ssm put-parameter --name /dsa/prod/github-id --type String --overwrite --value "PASTE_PROD_CLIENT_ID"
read -s SECRET && aws ssm put-parameter --name /dsa/prod/github-secret --type SecureString --overwrite --value "$SECRET"; unset SECRET

# GitHub, dev app
aws ssm put-parameter --name /dsa/dev/github-id --type String --overwrite --value "PASTE_DEV_CLIENT_ID"
read -s SECRET && aws ssm put-parameter --name /dsa/dev/github-secret --type SecureString --overwrite --value "$SECRET"; unset SECRET

# Google: one client, so the same values go under prod and dev
aws ssm put-parameter --name /dsa/prod/google-id --type String --overwrite --value "PASTE_GOOGLE_CLIENT_ID"
aws ssm put-parameter --name /dsa/dev/google-id  --type String --overwrite --value "PASTE_GOOGLE_CLIENT_ID"
read -s SECRET && for s in prod dev; do aws ssm put-parameter --name /dsa/$s/google-secret --type SecureString --overwrite --value "$SECRET"; done; unset SECRET
```

Verify (names only, never values):

```sh
aws ssm describe-parameters --parameter-filters "Key=Name,Option=BeginsWith,Values=/dsa/" --query "Parameters[].Name"
```

Expected: `session-key`, `github-id`, `github-secret`, `google-id`, `google-secret` under both `/dsa/prod/` and `/dsa/dev/`.

## 4. GitHub repo variable for the deploy role (done once)

```sh
gh variable set AWS_DEPLOY_ROLE_ARN --repo vjspranav/DSA-Practise --body arn:aws:iam::103258300679:role/dsa-github-deploy
```

The role trusts only `repo:vjspranav/DSA-Practise:ref:refs/heads/main`. The SAM artifacts bucket for
`sam deploy --s3-bucket` is `dsa-sam-artifacts-103258300679-ap-south-1`.

## 5. First prod deploy, then DNS at Namecheap

Push to `main` (the `Deploy API` workflow runs on changes under `infra/` or `api/`), or run it from the Actions tab
(workflow_dispatch). Locally, `cd infra && sam build -t template.yaml && sam deploy --config-env prod` does the same,
and `sam deploy --config-env dev` deploys the dev stack `dsa-api-dev`.

The certificate already exists (stack `dsa-cert`), so the prod deploy does not wait on DNS validation. After it
finishes, read the target and add the record in Namecheap, Domain List, Manage, Advanced DNS (the domain's nameservers
are `registrar-servers.com`):

```sh
aws cloudformation describe-stacks --stack-name dsa-api-prod --query "Stacks[0].Outputs"
```

Add a CNAME: Host `dsa-api`, Value the `CustomDomainTarget` output. Allow a few minutes for DNS.

## 6. Turn on the account UI

The Pages build reads the repo variable `VITE_API_URL`. While it is unset the account UI stays hidden. Set it only
once the API answers (step 7), then re-run the Pages deploy (push to `main` or run `Deploy to GitHub Pages`):

```sh
gh variable set VITE_API_URL --repo vjspranav/DSA-Practise --body https://dsa-api.vjspranav.dev
```

## 7. Verify

```sh
curl -i https://dsa-api.vjspranav.dev/me        # expect 401
```

## Local dev against the dev stack

Deploy the dev stack (`cd infra && sam build -t template.yaml && sam deploy --config-env dev`), take its API URL from
the stack outputs, then in `app/` copy `.env.example` to `.env.local` and run
`DSA_DEV_API=<dev api url> npm run dev`. Vite proxies `/api` to it, so cookies stay on `localhost:5173`.
