variable "aws_region" {
  type        = string
  default     = "ap-south-1"
  description = "Primary AWS cloud region for Campus CMS deployment"
}

variable "environment" {
  type        = string
  default     = "production"
  description = "Deployment environment (staging | production)"
}

variable "project_prefix" {
  type        = string
  default     = "campus-cms"
  description = "Resource naming prefix"
}
