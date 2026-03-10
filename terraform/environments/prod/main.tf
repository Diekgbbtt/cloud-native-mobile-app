terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}

provider "aws" {
  region                      = "eu-west-3"
  access_key                  = "NO_CREDENTIALS_REQUIRED"
  secret_key                  = "NO_CREDENTIALS_REQUIRED"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true

  endpoints {
    dynamodb = "http://localhost:4566"
  }
}

module "dynamodb" {
  source = "../../modules/dynamodb"
}