# Instructions on how to run the setup:

Make sure these are installed:
Docker
Terraform
npm

# LocalStack and Project Setup Guide

## Start LocalStack Container

```bash
docker run --rm -it \
  --network localstack-net \
  -p 127.0.0.1:4566:4566 \
  -p 127.0.0.1:4510-4559:4510-4559 \
  -p 127.0.0.1:443:443 \
  -e LOCALSTACK_AUTH_TOKEN=<YOUR_LOCALSTACK_AUTH_TOKEN> \
  -e AWS_ACCESS_KEY_ID=NO_CREDENTIAL_REQUIRED \
  -e AWS_SECRET_ACCESS_KEY=NO_CREDENTIAL_REQUIRED \
  -e MAIN_DOCKER_NETWORK=localstack-net \
  -e DISABLE_CORS_CHECKS=1 \
  --name localstack-main \
  -v /var/run/docker.sock:/var/run/docker.sock \
  localstack/localstack-pro


```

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

