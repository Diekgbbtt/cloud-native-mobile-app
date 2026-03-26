output "lambda_function_name" {
  description = "Name of the Google Auth Lambda function."
  value       = aws_lambda_function.google_auth.function_name
}

output "lambda_function_arn" {
  description = "ARN of the Google Auth Lambda function."
  value       = aws_lambda_function.google_auth.arn
}

output "lambda_invoke_arn" {
  description = "Invoke ARN of the Google Auth Lambda function (used by API Gateway integrations)."
  value       = aws_lambda_function.google_auth.invoke_arn
}
