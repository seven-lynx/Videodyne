output "relay_address" {
  description = "The relay's public IPv4 address. This is the value the house's tunnel config needs."
  value       = oci_core_public_ip.relay.ip_address
}

output "relay_port" {
  description = "The port the relay answers on. TLS terminates at home, so this forwards ciphertext."
  value       = 8443
}

output "tunnel_endpoint" {
  description = "The line the house's [Peer] takes for Endpoint."
  value       = "${oci_core_public_ip.relay.ip_address}:51820"
}

output "prove_it" {
  description = "One command to run from the house once its tunnel is up, with your own name in place of your-name.example."
  value       = "curl.exe --resolve your-name.example:8443:${oci_core_public_ip.relay.ip_address} https://your-name.example:8443/healthz"
}

output "instance_state" {
  description = "The instance's lifecycle state. PROVISIONING means the network is still coming up; cloud-init runs after RUNNING."
  value       = oci_core_instance.relay.state
}
