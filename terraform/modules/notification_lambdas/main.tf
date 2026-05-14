# ──────────────────────────────────────────────
# SQS queues + dead-letter queues
# ──────────────────────────────────────────────

resource "aws_sqs_queue" "newsletter_dlq" {
  name                      = "newsletter-dlq"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "events_notification_dlq" {
  name                      = "events-notification-dlq"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "newsletter" {
  name                      = "newsletter-queue"
  message_retention_seconds = 86400
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.newsletter_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue" "events_notification" {
  name                      = "events-notification-queue"
  message_retention_seconds = 86400
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.events_notification_dlq.arn
    maxReceiveCount     = 3
  })
}

resource "aws_sqs_queue" "chat_notification_dlq" {
  name                      = "chat-notification-dlq"
  message_retention_seconds = 1209600
}

resource "aws_sqs_queue" "chat_notification" {
  name                      = "chat-notification-queue"
  message_retention_seconds = 86400
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.chat_notification_dlq.arn
    maxReceiveCount     = 3
  })
}

# ──────────────────────────────────────────────
# Archive data sources
# ──────────────────────────────────────────────

data "archive_file" "notification_query_lambda" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/notification_query_lambda"
  output_path = "${path.module}/build/notification_query_lambda.zip"
}

data "archive_file" "device_token_lambda" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/device_token_lambda"
  output_path = "${path.module}/build/device_token_lambda.zip"
}

data "archive_file" "newsletter_scheduler" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/newsletter_scheduler"
  output_path = "${path.module}/build/newsletter_scheduler.zip"
}

data "archive_file" "newsletter_dispatcher" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/newsletter_dispatcher"
  output_path = "${path.module}/build/newsletter_dispatcher.zip"
}

data "archive_file" "event_ping_dispatcher" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/event_ping_dispatcher"
  output_path = "${path.module}/build/event_ping_dispatcher.zip"
}

data "archive_file" "push_receipt_checker" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/push_receipt_checker"
  output_path = "${path.module}/build/push_receipt_checker.zip"
}

data "archive_file" "chat_notification_dispatcher" {
  type        = "zip"
  source_dir  = "${path.module}/lambda/chat_notification_dispatcher"
  output_path = "${path.module}/build/chat_notification_dispatcher.zip"
}

# ──────────────────────────────────────────────
# IAM — notification_query_lambda
# ──────────────────────────────────────────────

resource "aws_iam_role" "notification_query_lambda" {
  name = "notification-query-lambda-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "notification_query_lambda_basic" {
  role       = aws_iam_role.notification_query_lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "notification_query_lambda_inline" {
  name = "notification-query-lambda-inline"
  role = aws_iam_role.notification_query_lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:PutItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:DeleteItem"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# IAM — device_token_lambda
# ──────────────────────────────────────────────

resource "aws_iam_role" "device_token_lambda" {
  name = "device-token-lambda-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "device_token_lambda_basic" {
  role       = aws_iam_role.device_token_lambda.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "device_token_lambda_inline" {
  name = "device-token-lambda-inline"
  role = aws_iam_role.device_token_lambda.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["dynamodb:PutItem"]
      Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan"]
        Resource = "*"
    }]
  })
}

# ──────────────────────────────────────────────
# IAM — newsletter_scheduler
# ──────────────────────────────────────────────

resource "aws_iam_role" "newsletter_scheduler" {
  name = "newsletter-scheduler-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "newsletter_scheduler_basic" {
  role       = aws_iam_role.newsletter_scheduler.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "newsletter_scheduler_inline" {
  name = "newsletter-scheduler-inline"
  role = aws_iam_role.newsletter_scheduler.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:GetItem", "dynamodb:Query", "dynamodb:Scan", "dynamodb:PutItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:SendMessage"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# IAM — newsletter_dispatcher
# ──────────────────────────────────────────────

resource "aws_iam_role" "newsletter_dispatcher" {
  name = "newsletter-dispatcher-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "newsletter_dispatcher_basic" {
  role       = aws_iam_role.newsletter_dispatcher.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "newsletter_dispatcher_inline" {
  name = "newsletter-dispatcher-inline"
  role = aws_iam_role.newsletter_dispatcher.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query", "dynamodb:PutItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["execute-api:ManageConnections"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# IAM — event_ping_dispatcher
# ──────────────────────────────────────────────

resource "aws_iam_role" "event_ping_dispatcher" {
  name = "event-ping-dispatcher-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "event_ping_dispatcher_basic" {
  role       = aws_iam_role.event_ping_dispatcher.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "event_ping_dispatcher_inline" {
  name = "event-ping-dispatcher-inline"
  role = aws_iam_role.event_ping_dispatcher.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["execute-api:ManageConnections"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# IAM — chat_notification_dispatcher
# ──────────────────────────────────────────────

resource "aws_iam_role" "chat_notification_dispatcher" {
  name = "chat-notification-dispatcher-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "chat_notification_dispatcher_basic" {
  role       = aws_iam_role.chat_notification_dispatcher.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "chat_notification_dispatcher_inline" {
  name = "chat-notification-dispatcher-inline"
  role = aws_iam_role.chat_notification_dispatcher.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Query", "dynamodb:GetItem", "dynamodb:PutItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:ReceiveMessage", "sqs:DeleteMessage", "sqs:GetQueueAttributes"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["execute-api:ManageConnections"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# IAM — push_receipt_checker
# ──────────────────────────────────────────────

resource "aws_iam_role" "push_receipt_checker" {
  name = "push-receipt-checker-role"

  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Principal = { Service = "lambda.amazonaws.com" }
      Action    = "sts:AssumeRole"
    }]
  })
}

resource "aws_iam_role_policy_attachment" "push_receipt_checker_basic" {
  role       = aws_iam_role.push_receipt_checker.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}

resource "aws_iam_role_policy" "push_receipt_checker_inline" {
  name = "push-receipt-checker-inline"
  role = aws_iam_role.push_receipt_checker.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["dynamodb:Scan", "dynamodb:UpdateItem"]
        Resource = "*"
      },
      {
        Effect   = "Allow"
        Action   = ["sqs:SendMessage"]
        Resource = "*"
      }
    ]
  })
}

# ──────────────────────────────────────────────
# CloudWatch log groups (explicit, 7-day retention)
# ──────────────────────────────────────────────


# resource "aws_cloudwatch_log_group" "notification_query_lambda" {
#   name              = "/aws/lambda/notification-query-lambda"
#   retention_in_days = 7
# }

# resource "aws_cloudwatch_log_group" "device_token_lambda" {
#  name              = "/aws/lambda/device-token-lambda"
#  retention_in_days = 7
# }

# resource "aws_cloudwatch_log_group" "newsletter_scheduler" {
#  name              = "/aws/lambda/newsletter-scheduler"
#  retention_in_days = 7
# }

#resource "aws_cloudwatch_log_group" "newsletter_dispatcher" {
#  name              = "/aws/lambda/newsletter-dispatcher"
#  retention_in_days = 7
# }

#resource "aws_cloudwatch_log_group" "event_ping_dispatcher" {
#  name              = "/aws/lambda/event-ping-dispatcher"
#  retention_in_days = 7
#}

#resource "aws_cloudwatch_log_group" "push_receipt_checker" {
#  name              = "/aws/lambda/push-receipt-checker"
#  retention_in_days = 7
#}"

# ──────────────────────────────────────────────
# Lambda functions
# ──────────────────────────────────────────────

resource "aws_lambda_function" "notification_query_lambda" {
  function_name    = "notification-query-lambda"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.notification_query_lambda.arn
  filename         = data.archive_file.notification_query_lambda.output_path
  source_code_hash = data.archive_file.notification_query_lambda.output_base64sha256
  timeout          = 10
  memory_size      = 256
  environment {
    variables = {
      CONNECTIONS_TABLE     = var.connections_table
      NOTIFICATIONS_TABLE   = var.notifications_table
      DYNAMODB_ENDPOINT     = var.dynamodb_endpoint
      AWS_REGION            = var.aws_region
      WS_URL                = var.ws_url
      AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    }
  }
}

resource "aws_lambda_function" "device_token_lambda" {
  function_name    = "device-token-lambda"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.device_token_lambda.arn
  filename         = data.archive_file.device_token_lambda.output_path
  source_code_hash = data.archive_file.device_token_lambda.output_base64sha256
  timeout          = 10
  memory_size      = 256
  environment {
    variables = {
      USERS_TABLE           = var.users_table
      DYNAMODB_ENDPOINT     = var.dynamodb_endpoint
      AWS_REGION            = var.aws_region
      AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
    }
  }
}

resource "aws_lambda_function" "newsletter_scheduler" {
  function_name    = "newsletter-scheduler"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.newsletter_scheduler.arn
  filename         = data.archive_file.newsletter_scheduler.output_path
  source_code_hash = data.archive_file.newsletter_scheduler.output_base64sha256
  timeout          = 120
  memory_size      = 512
  environment {
    variables = {
      DYNAMODB_ENDPOINT     = var.dynamodb_endpoint
      SQS_ENDPOINT          = var.sqs_endpoint
      AWS_REGION            = var.aws_region
      AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
      USERS_TABLE           = var.users_table
      SOCIAL_GRAPH_TABLE    = var.social_graph_table
      DAILY_POSTS_TABLE     = var.daily_posts_table
      EVENTS_TABLE          = var.events_table
      NEWSLETTERS_TABLE     = var.newsletters_table
      NEWSLETTER_QUEUE_URL  = aws_sqs_queue.newsletter.url
    }
  }
}

resource "aws_lambda_function" "newsletter_dispatcher" {
  function_name    = "newsletter-dispatcher"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.newsletter_dispatcher.arn
  filename         = data.archive_file.newsletter_dispatcher.output_path
  source_code_hash = data.archive_file.newsletter_dispatcher.output_base64sha256
  timeout          = 60
  memory_size      = 256
  environment {
    variables = {
      DYNAMODB_ENDPOINT       = var.dynamodb_endpoint
      SQS_ENDPOINT            = var.sqs_endpoint
      AWS_REGION              = var.aws_region
      AWS_ACCESS_KEY_ID       = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY   = "NO_CREDENTIALS_REQUIRED"
      CONNECTIONS_TABLE       = var.connections_table
      USERS_TABLE             = var.users_table
      NOTIFICATIONS_TABLE     = var.notifications_table
      NEWSLETTER_QUEUE_URL    = aws_sqs_queue.newsletter.url
      WS_EXECUTE_API_ENDPOINT = var.ws_execute_api_endpoint
    }
  }
}

resource "aws_lambda_function" "event_ping_dispatcher" {
  function_name    = "event-ping-dispatcher"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.event_ping_dispatcher.arn
  filename         = data.archive_file.event_ping_dispatcher.output_path
  source_code_hash = data.archive_file.event_ping_dispatcher.output_base64sha256
  timeout          = 30
  memory_size      = 256
  environment {
    variables = {
      DYNAMODB_ENDPOINT       = var.dynamodb_endpoint
      AWS_REGION              = var.aws_region
      AWS_ACCESS_KEY_ID       = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY   = "NO_CREDENTIALS_REQUIRED"
      SOCIAL_GRAPH_TABLE      = var.social_graph_table
      CONNECTIONS_TABLE       = var.connections_table
      USERS_TABLE             = var.users_table
      NOTIFICATIONS_TABLE     = var.notifications_table
      WS_EXECUTE_API_ENDPOINT = var.ws_execute_api_endpoint
    }
  }
}

resource "aws_lambda_function" "push_receipt_checker" {
  function_name    = "push-receipt-checker"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.push_receipt_checker.arn
  filename         = data.archive_file.push_receipt_checker.output_path
  source_code_hash = data.archive_file.push_receipt_checker.output_base64sha256
  timeout          = 60
  memory_size      = 256
  environment {
    variables = {
      DYNAMODB_ENDPOINT     = var.dynamodb_endpoint
      SQS_ENDPOINT          = var.sqs_endpoint
      AWS_REGION            = var.aws_region
      AWS_ACCESS_KEY_ID     = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY = "NO_CREDENTIALS_REQUIRED"
      NOTIFICATIONS_TABLE   = var.notifications_table
      EVENTS_QUEUE_URL      = aws_sqs_queue.events_notification.url
    }
  }
}

resource "aws_lambda_function" "chat_notification_dispatcher" {
  function_name    = "chat-notification-dispatcher"
  runtime          = "python3.11"
  handler          = "handler.lambda_handler"
  role             = aws_iam_role.chat_notification_dispatcher.arn
  filename         = data.archive_file.chat_notification_dispatcher.output_path
  source_code_hash = data.archive_file.chat_notification_dispatcher.output_base64sha256
  timeout          = 30
  memory_size      = 256
  environment {
    variables = {
      DYNAMODB_ENDPOINT       = var.dynamodb_endpoint
      AWS_REGION              = var.aws_region
      AWS_ACCESS_KEY_ID       = "NO_CREDENTIALS_REQUIRED"
      AWS_SECRET_ACCESS_KEY   = "NO_CREDENTIALS_REQUIRED"
      CONNECTIONS_TABLE       = var.connections_table
      USERS_TABLE             = var.users_table
      NOTIFICATIONS_TABLE     = var.notifications_table
      WS_EXECUTE_API_ENDPOINT = var.ws_execute_api_endpoint
    }
  }
}

# ──────────────────────────────────────────────
# SQS event source mapping — chat_notification_dispatcher
# ──────────────────────────────────────────────

resource "aws_lambda_event_source_mapping" "chat_notification_sqs" {
  event_source_arn = aws_sqs_queue.chat_notification.arn
  function_name    = aws_lambda_function.chat_notification_dispatcher.arn
  batch_size       = 10
  enabled          = true
}

# ──────────────────────────────────────────────
# SQS event source mapping — event_ping_dispatcher
# ──────────────────────────────────────────────

resource "aws_lambda_event_source_mapping" "event_ping_sqs" {
  event_source_arn = aws_sqs_queue.events_notification.arn
  function_name    = aws_lambda_function.event_ping_dispatcher.arn
  batch_size       = 10
  enabled          = true
}

# ──────────────────────────────────────────────
# EventBridge — newsletter_scheduler
# ──────────────────────────────────────────────

resource "aws_cloudwatch_event_rule" "newsletter_scheduler" {
  name                = "newsletter-scheduler-rule"
  schedule_expression = "cron(55 10 * * ? *)"
}

resource "aws_cloudwatch_event_target" "newsletter_scheduler" {
  rule      = aws_cloudwatch_event_rule.newsletter_scheduler.name
  arn       = aws_lambda_function.newsletter_scheduler.arn
  target_id = "newsletter_scheduler"
}

resource "aws_lambda_permission" "newsletter_scheduler_eb" {
  statement_id  = "AllowEventBridgeNewsletterScheduler"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.newsletter_scheduler.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.newsletter_scheduler.arn
}

# ──────────────────────────────────────────────
# EventBridge — newsletter_dispatcher
# ──────────────────────────────────────────────

resource "aws_cloudwatch_event_rule" "newsletter_dispatcher" {
  name                = "newsletter-dispatcher-rule"
  schedule_expression = "cron(58 10 * * ? *)"
}

resource "aws_cloudwatch_event_target" "newsletter_dispatcher" {
  rule      = aws_cloudwatch_event_rule.newsletter_dispatcher.name
  arn       = aws_lambda_function.newsletter_dispatcher.arn
  target_id = "newsletter_dispatcher"
}

resource "aws_lambda_permission" "newsletter_dispatcher_eb" {
  statement_id  = "AllowEventBridgeNewsletterDispatcher"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.newsletter_dispatcher.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.newsletter_dispatcher.arn
}

# ──────────────────────────────────────────────
# EventBridge — push_receipt_checker
# ──────────────────────────────────────────────

resource "aws_cloudwatch_event_rule" "push_receipt_checker" {
  name                = "push-receipt-checker-rule"
  schedule_expression = "rate(5 minutes)"
}

resource "aws_cloudwatch_event_target" "push_receipt_checker" {
  rule      = aws_cloudwatch_event_rule.push_receipt_checker.name
  arn       = aws_lambda_function.push_receipt_checker.arn
  target_id = "push_receipt_checker"
}

resource "aws_lambda_permission" "push_receipt_checker_eb" {
  statement_id  = "AllowEventBridgePushReceiptChecker"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.push_receipt_checker.function_name
  principal     = "events.amazonaws.com"
  source_arn    = aws_cloudwatch_event_rule.push_receipt_checker.arn
}

# ──────────────────────────────────────────────
# REST API Gateway — data source for existing /user
# ──────────────────────────────────────────────

data "aws_api_gateway_resource" "user_root" {
  rest_api_id = var.rest_api_id
  path        = "/user"
}

# ──────────────────────────────────────────────
# REST API Gateway — /bff/load
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "bff" {
  rest_api_id = var.rest_api_id
  parent_id   = var.root_resource_id
  path_part   = "bff"
}

resource "aws_api_gateway_resource" "bff_load" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.bff.id
  path_part   = "load"
}

resource "aws_api_gateway_method" "bff_load_get" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.bff_load.id
  http_method   = "GET"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "bff_load_get" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.bff_load.id
  http_method             = aws_api_gateway_method.bff_load_get.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.notification_query_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# REST API Gateway — /notification/list
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "notification_root" {
  rest_api_id = var.rest_api_id
  parent_id   = var.root_resource_id
  path_part   = "notification"
}

resource "aws_api_gateway_resource" "notification_list" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.notification_root.id
  path_part   = "list"
}

resource "aws_api_gateway_method" "notification_list_get" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.notification_list.id
  http_method   = "GET"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "notification_list_get" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.notification_list.id
  http_method             = aws_api_gateway_method.notification_list_get.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.notification_query_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# REST API Gateway — /notification/unread-count
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "notification_unread_count" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.notification_root.id
  path_part   = "unread-count"
}

resource "aws_api_gateway_method" "notification_unread_count_get" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.notification_unread_count.id
  http_method   = "GET"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "notification_unread_count_get" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.notification_unread_count.id
  http_method             = aws_api_gateway_method.notification_unread_count_get.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.notification_query_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# REST API Gateway — /notification/mark-read
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "notification_mark_read" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.notification_root.id
  path_part   = "mark-read"
}

resource "aws_api_gateway_method" "notification_mark_read_post" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.notification_mark_read.id
  http_method   = "POST"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "notification_mark_read_post" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.notification_mark_read.id
  http_method             = aws_api_gateway_method.notification_mark_read_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.notification_query_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# REST API Gateway — /notification/delete
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "notification_delete" {
  rest_api_id = var.rest_api_id
  parent_id   = aws_api_gateway_resource.notification_root.id
  path_part   = "delete"
}

resource "aws_api_gateway_method" "notification_delete_post" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.notification_delete.id
  http_method   = "POST"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "notification_delete_post" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.notification_delete.id
  http_method             = aws_api_gateway_method.notification_delete_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.notification_query_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# REST API Gateway — /user/device-token
# ──────────────────────────────────────────────

resource "aws_api_gateway_resource" "user_device_token" {
  rest_api_id = var.rest_api_id
  parent_id   = data.aws_api_gateway_resource.user_root.id
  path_part   = "device-token"
}

resource "aws_api_gateway_method" "user_device_token_post" {
  rest_api_id   = var.rest_api_id
  resource_id   = aws_api_gateway_resource.user_device_token.id
  http_method   = "POST"
  authorization = "COGNITO_USER_POOLS"
  authorizer_id = var.cognito_authorizer_id
}

resource "aws_api_gateway_integration" "user_device_token_post" {
  rest_api_id             = var.rest_api_id
  resource_id             = aws_api_gateway_resource.user_device_token.id
  http_method             = aws_api_gateway_method.user_device_token_post.http_method
  integration_http_method = "POST"
  type                    = "AWS_PROXY"
  uri                     = aws_lambda_function.device_token_lambda.invoke_arn
}

# ──────────────────────────────────────────────
# Lambda permissions — API Gateway invocations
# ──────────────────────────────────────────────

resource "aws_lambda_permission" "notification_query_apigw" {
  statement_id  = "AllowAPIGatewayNotificationQuery"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.notification_query_lambda.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "arn:aws:execute-api:${var.aws_region}:000000000000:${var.rest_api_id}/*/*"
}

resource "aws_lambda_permission" "device_token_apigw" {
  statement_id  = "AllowAPIGatewayDeviceToken"
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.device_token_lambda.function_name
  principal     = "apigateway.amazonaws.com"
  source_arn    = "arn:aws:execute-api:${var.aws_region}:000000000000:${var.rest_api_id}/*/*"
}
