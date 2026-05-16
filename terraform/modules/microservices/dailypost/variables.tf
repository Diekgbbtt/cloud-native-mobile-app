variable "service_name" {
  description = "Name of the microservice"
  type        = string
}

variable "image" {
  description = "Docker image to run"
  type        = string
}

variable "port" {
  description = "Port exposed by the container"
  type        = number
}

variable "cluster_id" {
  description = "ECS cluster ID"
  type        = string
}

variable "subnets" {
  description = "Subnets for networking"
  type        = list(string)
}

variable "security_groups" {
  description = "Security groups for the service"
  type        = list(string)
}

variable "environment" {
  description = "Environment variables for container"
  type        = map(string)
  default     = {}
}

variable "service_registry_arn" {
  description = "Optional Cloud Map service registry ARN for ECS service discovery."
  type        = string
  default     = null
}
