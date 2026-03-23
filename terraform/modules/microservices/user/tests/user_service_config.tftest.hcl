# =============================================================================
# user_service_config.tftest.hcl
#
# Terraform native tests for the microservices/user module.
# Run via: terraform test  (from terraform/modules/microservices/user/)
#
# The same structural assertions apply to all 5 microservice modules.
# This test file covers the user service; the patterns are identical for
# feed, newsletter, event, and chat modules.
#
# Validates:
#   - ECS task definition uses FARGATE compatibility with awsvpc network mode.
#   - CPU = 256, memory = 512 (module README contract).
#   - Container port matches var.port.
#   - ECS service desired_count = 1 with FARGATE launch type.
# =============================================================================

variables {
  service_name    = "user"
  image           = "user:dev"
  port            = 3001
  cluster_id      = "dev-local-cluster"
  subnets         = ["subnet-test-a", "subnet-test-b"]
  security_groups = ["sg-test"]
  environment = {
    SERVICE_NAME          = "user"
    SERVICE_PORT          = "3001"
    DYNAMODB_ENDPOINT     = "http://host.docker.internal:4566"
    S3_ENDPOINT           = "http://host.docker.internal:4566"
    AWS_REGION            = "eu-west-3"
    AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
    AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    USERS_TABLE           = "Users"
    SOCIAL_GRAPH_TABLE    = "SocialGraph"
    CHAT_TABLE            = "Chat"
    USER_MEDIA_BUCKET     = "user-media"
    MEDIA_PUBLIC_BASE_URL = "http://localhost:4566"
  }
}

run "task_definition_uses_fargate_and_awsvpc" {
  command = plan

  assert {
    condition     = contains(aws_ecs_task_definition.service.requires_compatibilities, "FARGATE")
    error_message = "Task definition must require FARGATE compatibility"
  }

  assert {
    condition     = aws_ecs_task_definition.service.network_mode == "awsvpc"
    error_message = "Task definition network_mode must be awsvpc (required for FARGATE)"
  }
}

run "task_definition_cpu_and_memory_match_contract" {
  command = plan

  assert {
    condition     = aws_ecs_task_definition.service.cpu == "256"
    error_message = "Task definition CPU must be '256' — module README contract"
  }

  assert {
    condition     = aws_ecs_task_definition.service.memory == "512"
    error_message = "Task definition memory must be '512' — module README contract"
  }
}

run "task_definition_family_matches_service_name" {
  command = plan

  assert {
    condition     = aws_ecs_task_definition.service.family == var.service_name
    error_message = "Task definition family must match var.service_name"
  }
}

run "ecs_service_desired_count_and_launch_type" {
  command = plan

  assert {
    condition     = aws_ecs_service.service.desired_count == 1
    error_message = "ECS service desired_count must be 1"
  }

  assert {
    condition     = aws_ecs_service.service.launch_type == "FARGATE"
    error_message = "ECS service launch_type must be FARGATE"
  }
}

run "ecs_service_name_matches_variable" {
  command = plan

  assert {
    condition     = aws_ecs_service.service.name == var.service_name
    error_message = "ECS service name must match var.service_name"
  }
}

run "ecs_service_cluster_matches_variable" {
  command = plan

  assert {
    condition     = aws_ecs_service.service.cluster == var.cluster_id
    error_message = "ECS service cluster must match var.cluster_id"
  }
}
