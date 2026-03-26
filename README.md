# Instructions on how to run the setup:

Make sure these are installed:
Docker
Terraform
npm

# LocalStack and Project Setup Guide

### 1.1 Starting the Container

The container **must** be named `localstack-main` — the seeding scripts rely on this name to copy files into the container and execute commands inside it.

```bash
docker network create localstack-net >/dev/null 2>&1 || true

docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN=<your-localstack-auth-token> \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro
```
or if you have already installed the localstack please use the following command
```
LOCALSTACK_EXTRA_CORS_ALLOWED_ORIGINS="*" LOCALSTACK_EXTRA_CORS_ALLOWED_HEADERS="*" localstack start -d
```

> **Note:** `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY` are stale placeholder values — LocalStack does not enforce real credentials. `LOCALSTACK_AUTH_TOKEN` is required to activate the Pro features. The `--platform` flag is not needed and should be omitted unless cross-platform emulation is explicitly required.

## Clone the repository and run Terraform.

```
git clone https://github.com/asefs26/team-2.git
cd team-2/terraform/environments/dev

terraform init
terraform apply --auto-approve

```
## Run the frontend


```
//From the root directory /team-2

npm install
npm start --clear

# You can login into the app with following details: 
username : test.user@example.com
password : TestPass123A
   
```



