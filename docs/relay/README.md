# The relay, built in one apply

[Route E](../REMOTE.md#route-e---a-relay-you-own) needs a small server that holds `8443` open and
forwards it to the house over a tunnel the house dials out. This folder is that server, described
instead of clicked: an Oracle Cloud stack that creates its own network, both firewalls, the machine and
the tunnel in a single apply, and a **Destroy** that takes all of it away.

It exists because the console tour has one trap that stops a person cold. The *Assign a public IPv4
address* field stays disabled until a public subnet already exists, and choosing *create a new one* in
the same form does not create it - so the field never enables and the only button on offer is *Next*.
An apply has no such order to get wrong.

## What it makes

| Piece | Why |
|---|---|
| a virtual cloud network, an internet gateway, a route table | what the console wizard builds, so nobody builds it |
| a security list with TCP `8443` and UDP `51820` | the cloud half of the two firewalls; the image's own half is in `cloud-init.sh.tftpl` |
| a public subnet | the thing the public-IP field was waiting for |
| an Ubuntu 24.04 instance | `VM.Standard.A1.Flex`, 1 OCPU and 6 GB by default |
| `cloud-init.sh.tftpl` as user data | WireGuard, nginx and the `stream` forwarder, in one run |
| a **reserved** public IPv4 | an ephemeral address changes on a stop and start, and the house's `Endpoint` would then point at nothing |

Nothing here carries a Videodyne key or a certificate: TLS terminates at home, so the relay only ever
holds ciphertext. The keys it does hold are WireGuard's own.

## What a person does

1. Mint the relay's tunnel pair where the house can keep both halves:

   ```powershell
   & 'C:\Program Files\WireGuard\wg.exe' genkey | Tee-Object -FilePath relay-private.key | & 'C:\Program Files\WireGuard\wg.exe' pubkey
   ```

   The private half goes into the stack and never leaves the two machines. The public half is what the
   house's tunnel config needs, so keep both files together - `Documents\VideodyneRelay\` is where the
   rest of this route's material already lives.

2. Sign in at `cloud.oracle.com`, then **Developer Services → Resource Manager → Stacks → Create stack
   → My configuration → Folder**, and upload this folder as a zip.

3. **Next**. The compartment dropdown is the only choice that has to be made; every other field has a
   default, and the two keys are described in `variables.tf`.

4. **Create**, then **Apply** - and watch the **job**, not the stack. The job's state is the answer:
   `Succeeded` means the box exists and cloud-init is running on it; `Failed` means the first error in
   its **Logs** is the whole story. If it says *out of host capacity*, that is the free tier's normal
   answer rather than a mistake: raise `availability_domain_index`, or set `shape` to
   `VM.Standard.E2.1.Micro`. One more constraint that bites later: Always Free resources exist **only
   in the tenancy's home region**, so the stack has to be created there.

5. Read the address. The stack's outputs are on the **job**, not on the stack page: open the finished
   **Apply** row in the stack's Jobs list and select **Outputs** (`relay_address`, `tunnel_endpoint`,
   `prove_it`). The same value needs none of that - **Compute → Instances**, the *Public IP address*
   column on the `videodyne-relay` row, or **Networking → IP management → Reserved public IPs**, the
   `videodyne-relay-ip` row.

6. On the house, add the second `[Peer]` to its tunnel config - `PublicKey` from step 1,
   `Endpoint` from step 5, `AllowedIPs = 10.10.0.1/32`, `PersistentKeepalive = 25` - save it, and
   toggle the tunnel off and on. Then, from the house:

   ```powershell
   curl.exe --resolve your-name.example:8443:<relay_address> https://your-name.example:8443/healthz
   ```

   `{"ok":true}` is the whole proof: the relay answered, the tunnel carried the connection home, and the
   certificate matched the name. Give the name a short-TTL `A` record only after that.

## When it does not answer

| Symptom | What it is |
|---|---|
| the instance list says *No items to display* | there is no instance to show, and the **Jobs** list on the stack's page says whether an apply ever ran and how it ended |
| the stack itself is not in the list | Resource Manager is per region: the console's region selector, top right, is on a different region from the one the stack was created in |
| the apply succeeded and the list is still empty | the compartment scope on the Instances page - the instance is in the compartment the stack was created in |
| the job failed with *out of host capacity* | shape capacity in that availability domain; change `availability_domain_index` or `shape` and apply again |
| nothing connects on `8443` | the security list - the rule is in this stack, so a hand-edited one elsewhere is the usual cause |
| nginx answers, nothing behind it | the tunnel: the house peer's `Endpoint`, or UDP `51820` |
| the tunnel is up, the house is unreachable | from the box, `curl -k https://10.10.0.2:8443/healthz` names it |
| the instance never appears | shape capacity; change the availability domain or the shape and apply again |

The box's own trail is `/var/log/cloud-init-output.log`; `/var/log/videodyne-relay.log` is written only
when the run reached its last line.

## Undoing it

**Destroy** on the stack removes the instance, the address, the subnet, the rules and the network. The
house's `A` record and its tunnel config are the only things left to undo by hand, and the `AAAA` record
was never part of this.
