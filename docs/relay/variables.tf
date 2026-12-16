variable "compartment_ocid" {
  description = "The compartment to build in. Resource Manager fills this from the stack."
  type        = string
}

variable "tenancy_ocid" {
  description = "The tenancy, so the availability domains can be listed. Resource Manager fills this."
  type        = string
}

variable "region" {
  description = "The tenancy's home region. Resource Manager fills this, and an always-free instance has to be in it."
  type        = string
}

variable "name_prefix" {
  description = "The display name every resource in the stack is given."
  type        = string
  default     = "videodyne-relay"
}

variable "shape" {
  description = <<-EOT
    VM.Standard.A1.Flex is always free up to the monthly allowance of 1,500 OCPU hours and
    9,000 GB hours - 2 OCPUs and 12 GB for an always-free tenancy. VM.Standard.E2.1.Micro is
    always free on its own, but Oracle allows it in one availability domain only.
  EOT
  type        = string
  default     = "VM.Standard.A1.Flex"

  validation {
    condition     = contains(["VM.Standard.A1.Flex", "VM.Standard.E2.1.Micro"], var.shape)
    error_message = "Use VM.Standard.A1.Flex, or VM.Standard.E2.1.Micro when the Ampere shape is out of capacity."
  }
}

variable "ocpus" {
  description = "OCPUs for VM.Standard.A1.Flex. Ignored by a fixed shape."
  type        = number
  default     = 1
}

variable "memory_in_gbs" {
  description = "Memory for VM.Standard.A1.Flex. Ignored by a fixed shape."
  type        = number
  default     = 6
}

variable "availability_domain_index" {
  description = "Which availability domain to try. \"Out of host capacity\" is normal - raise this by one, or take VM.Standard.E2.1.Micro."
  type        = number
  default     = 0
}

variable "vcn_cidr" {
  description = "Address range of the relay's own virtual cloud network."
  type        = string
  default     = "10.0.0.0/16"
}

variable "subnet_cidr" {
  description = "Address range of the public subnet, inside vcn_cidr."
  type        = string
  default     = "10.0.1.0/24"
}

variable "image_ocid" {
  description = "Leave empty to take the newest Canonical Ubuntu 24.04 image for the shape. Set it when the plan cannot find one."
  type        = string
  default     = ""
}

variable "ssh_public_key" {
  description = "Optional. An OpenSSH public key, for debugging the box over SSH. Nothing the relay needs."
  type        = string
  default     = ""
}

variable "ssh_source_cidr" {
  description = "Optional. The one address SSH is opened to, such as 203.0.113.7/32. Empty opens no SSH rule at all."
  type        = string
  default     = ""
}

variable "relay_wg_private_key" {
  description = "The relay's WireGuard private key, from `wg genkey`. Its public half belongs in the house's tunnel config."
  type        = string
  sensitive   = true
}

variable "house_wg_public_key" {
  description = "The house's WireGuard public key, from `wg pubkey` on the machine that serves the stream."
  type        = string
}

variable "relay_tunnel_address" {
  description = "The relay's own address inside the tunnel."
  type        = string
  default     = "10.10.0.1/24"
}

variable "house_tunnel_address" {
  description = "The house's address inside the tunnel, without the prefix length."
  type        = string
  default     = "10.10.0.2"
}
