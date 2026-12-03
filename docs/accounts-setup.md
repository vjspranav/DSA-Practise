# Accounts backend: owner setup

Already done for you: SAM CLI installed, stack `dsa-bootstrap` deployed in ap-south-1 (GitHub OIDC provider, deploy role
`dsa-github-deploy`, artifacts bucket `dsa-sam-artifacts-103258300679-ap-south-1`), and the session keys
`/dsa/dev/session-key` and `/dsa/prod/session-key` created in SSM. What remains is manual.

Setup for every command below:

```sh
export PATH="$HOME/.local/bin:$PATH"
export AWS_REGION=ap-south-1
```

## 1. GitHub OAuth Apps (two)

Create both at https://github.com/settings/developers (OAuth Apps, New OAuth App).

| App | Homepage URL | Authorization callback URL |
| --- | --- | --- |
| DSA Practise (prod) | `https://dsa.vjspranav.dev` | `https://dsa-api.vjspranav.dev/auth/github/callback` |
| DSA Practise (dev) | `http://localhost:5173` | `http://localhost:5173/api/auth/github/callback` |

On each app, click Generate a new client secret and keep the page open until step 3 is done.

## 2. Google OAuth client

1. Open https://console.cloud.google.com/apis/credentials in a project (create one if needed).
2. OAuth consent screen: User type External, set the app name and your support email, add scopes `openid`, `email`,
   `profile`, save. You can leave it in Testing and add yourself as a test user, or publish it.
3. Credentials, Create credentials, OAuth client ID, type Web application.
   - Authorized JavaScript origins: `https://dsa.vjspranav.dev` and `http://localhost:5173`
   - Authorized redirect URIs: `https://dsa-api.vjspranav.dev/auth/google/callback` and
     `http://localhost:5173/api/auth/google/callback`

## 3. Store ids and secrets in SSM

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

## 4. GitHub repo variable for the deploy role

```sh
gh variable set AWS_DEPLOY_ROLE_ARN --repo vjspranav/DSA-Practise --body arn:aws:iam::103258300679:role/dsa-github-deploy
```

The role trusts only `repo:vjspranav/DSA-Practise:ref:refs/heads/main`. The SAM artifacts bucket for
`sam deploy --s3-bucket` is `dsa-sam-artifacts-103258300679-ap-south-1`.

## 5. DNS at Namecheap

The domain's nameservers are `registrar-servers.com`, so records go in Namecheap, Domain List, Manage, Advanced DNS.
The values come from the prod stack, so do this after the first prod deploy (the deploy workflow, or `sam deploy` from
`infra/`). The certificate stays Pending until the validation record exists, so the first deploy waits; add the record
while it waits.

1. ACM validation CNAME. Read it from the certificate (the Host and Value shown are full names; in Namecheap drop the
   trailing `.vjspranav.dev` from the Host, and keep the trailing dot off the Value if Namecheap rejects it):

   ```sh
   CERT=$(aws cloudformation describe-stack-resources --stack-name <prod-stack-name> --query "StackResources[?ResourceType=='AWS::CertificateManager::Certificate'].PhysicalResourceId" --output text)
   aws acm describe-certificate --certificate-arn "$CERT" --query "Certificate.DomainValidationOptions[0].ResourceRecord"
   ```

   Add a CNAME with that Name as Host and that Value as target.
2. API CNAME: Host `api.dsa`, type CNAME, target the API Gateway regional domain name from the stack outputs:

   ```sh
   aws cloudformation describe-stacks --stack-name <prod-stack-name> --query "Stacks[0].Outputs"
   ```

Replace `<prod-stack-name>` with the stack name the deploy workflow uses (it must start with `dsa-`).

## 6. Verify

```sh
curl -i https://dsa-api.vjspranav.dev/me        # expect 401
```
