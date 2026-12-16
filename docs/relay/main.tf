# The relay of Route E (docs/REMOTE.md), built in one apply.
#
# Resource Manager runs this inside the tenancy, so the network, both firewalls, the machine and the
# tunnel are created together - which is the part a person following a console tour gets wrong, because
# the public-IP field only enables once a public subnet already exists.

terraform {
  required_version = ">= 1.5.0"

  required_providers {
    oci = {
      source  = "oracle/oci"
      version = ">= 6.0.0"
    }
  }
}

locals {
  flex = var.shape == "VM.Standard.A1.Flex"

  image_id = var.image_ocid != "" ? var.image_ocid : data.oci_core_images.ubuntu.images[0].id
}

data "oci_identity_availability_domains" "ads" {
  compartment_id = var.tenancy_ocid
}

# Ubuntu, resolved by name so nobody types a per-region image OCID. The shape is part of the filter
# because an Arm shape takes an Arm image.
data "oci_core_images" "ubuntu" {
  compartment_id           = var.compartment_ocid
  operating_system         = "Canonical Ubuntu"
  operating_system_version = "24.04"
  shape                    = var.shape
  sort_by                  = "TIMECREATED"
  sort_order               = "DESC"
}

resource "oci_core_vcn" "relay" {
  compartment_id = var.compartment_ocid
  cidr_blocks    = [var.vcn_cidr]
  display_name   = var.name_prefix
  dns_label      = "relay"
}

resource "oci_core_internet_gateway" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "${var.name_prefix}-igw"
  enabled        = true
}

resource "oci_core_route_table" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "${var.name_prefix}-rt"

  route_rules {
    destination       = "0.0.0.0/0"
    destination_type  = "CIDR_BLOCK"
    network_entity_id = oci_core_internet_gateway.relay.id
  }
}

# The cloud half of the two firewalls. The image's own half is in cloud-init.sh.tftpl, which inserts
# its ACCEPT rules above the default REJECT.
resource "oci_core_security_list" "relay" {
  compartment_id = var.compartment_ocid
  vcn_id         = oci_core_vcn.relay.id
  display_name   = "${var.name_prefix}-sl"

  egress_security_rules {
    destination      = "0.0.0.0/0"
    destination_type = "CIDR_BLOCK"
    protocol         = "all"
  }

  ingress_security_rules {
    description = "the relay's TLS door"
    protocol    = "6"
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"

    tcp_options {
      min = 8443
      max = 8443
    }
  }

  ingress_security_rules {
    description = "the tunnel's handshake"
    protocol    = "17"
    source      = "0.0.0.0/0"
    source_type = "CIDR_BLOCK"

    udp_options {
      min = 51820
      max = 51820
    }
  }

  dynamic "ingress_security_rules" {
    for_each = var.ssh_source_cidr == "" ? [] : [1]

    content {
      description = "SSH, from one address, only when one was named"
      protocol    = "6"
      source      = var.ssh_source_cidr
      source_type = "CIDR_BLOCK"

      tcp_options {
        min = 22
        max = 22
      }
    }
  }
}

resource "oci_core_subnet" "relay" {
  compartment_id             = var.compartment_ocid
  vcn_id                     = oci_core_vcn.relay.id
  cidr_block                 = var.subnet_cidr
  display_name               = "${var.name_prefix}-public"
  dns_label                  = "public"
  route_table_id             = oci_core_route_table.relay.id
  security_list_ids          = [oci_core_security_list.relay.id]
  prohibit_public_ip_on_vnic = false
}

resource "oci_core_instance" "relay" {
  availability_domain = data.oci_identity_availability_domains.ads.availability_domains[var.availability_domain_index].name
  compartment_id      = var.compartment_ocid
  display_name        = var.name_prefix
  shape               = var.shape

  dynamic "shape_config" {
    for_each = local.flex ? [1] : []

    content {
      ocpus         = var.ocpus
      memory_in_gbs = var.memory_in_gbs
    }
  }

  source_details {
    source_type = "image"
    source_id   = local.image_id
  }

  create_vnic_details {
    subnet_id        = oci_core_subnet.relay.id
    assign_public_ip = false
    display_name     = "${var.name_prefix}-vnic"
  }

  metadata = {
    ssh_authorized_keys = var.ssh_public_key
    user_data = base64encode(templatefile("${path.module}/cloud-init.sh.tftpl", {
      relay_private_key = var.relay_wg_private_key
      house_public_key  = var.house_wg_public_key
      relay_address     = var.relay_tunnel_address
      house_address     = var.house_tunnel_address
    }))
  }

  # A second apply must not push user data at a machine that is already forwarding. To change a key,
  # edit the box.
  lifecycle {
    ignore_changes = [metadata]
  }
}

data "oci_core_vnic_attachments" "relay" {
  compartment_id = var.compartment_ocid
  instance_id    = oci_core_instance.relay.id
}

data "oci_core_private_ips" "relay" {
  vnic_id = data.oci_core_vnic_attachments.relay.vnic_attachments[0].vnic_id
}

# Reserved, not ephemeral: an ephemeral address changes when an instance is stopped and started, and
# the house's Endpoint would then point at nothing. A reserved address costs nothing while attached.
resource "oci_core_public_ip" "relay" {
  compartment_id = var.compartment_ocid
  lifetime       = "RESERVED"
  display_name   = "${var.name_prefix}-ip"
  private_ip_id  = data.oci_core_private_ips.relay.private_ips[0].id
}
