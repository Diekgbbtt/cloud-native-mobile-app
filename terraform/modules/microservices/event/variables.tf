variable "service_name" {
  description = "Name of the microservice (used as the Docker container name)"
  type        = string
}

variable "image" {
  description = "Docker image to run"
  type        = string
}

variable "port" {
  description = "Port exposed by the container (bound to the same host port)"
  type        = number
}

variable "environment" {
  description = "Environment variables for the container"
  type        = map(string)
  default     = {}
}

variable "image_build_id" {
  description = "ID of the image-build null_resource; forces container restart whenever images are rebuilt"
  type        = string
}
