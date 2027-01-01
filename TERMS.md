# Terms of use

**Draft, 2027-01-01, for the owner's review.** This is not in force and has not been reviewed by a
lawyer. Every clause that needs a decision the code cannot make is marked **owner to confirm**, and
the rest is what this repository actually does.

## What this is

Videodyne is self-hosted software: a server that turns a media library you already own into live
television channels, and clients that watch them. You install it on hardware you control and you
are the one operating it. There is no account, no hosted service, and no server run by the project.
The software is published under the MIT license in `LICENSE`, which is the grant that governs your
right to use, copy, change and redistribute it; these terms add nothing to that grant and take
nothing away from it.

Because you run it, you are the operator. What your server stores, who can reach it, and what it
streams is your setup, not ours.

## What the software does, and what that means for you

- **It reads the files you point it at.** The library, the guide, the schedule and the channels are
  built from your own files. Nothing is uploaded anywhere by the server on its own; the outbound
  requests a build can make are the ones listed in `docs/PRIVACY.md`.
- **It stores its state on your machine.** The database, the covers and the settings live in the
  config directory `docs/PRIVACY.md` names, and backing them up or deleting them is yours to do.
- **It can be reached from the network you open it to.** Whoever can reach the port can watch.
  Pairing, the access key and the network boundary are the controls, and `docs/REMOTE.md` says what
  each one exposes.
- **It does not sell, charge or bill anyone.** No payment code exists in this repository, and a
  release includes no paid plan. If that changes, this page changes first.

## No warranty

The software is provided as it is, under the MIT license's own warranty disclaimer: without warranty
of any kind, express or implied, including the warranties of merchantability, fitness for a
particular purpose and non-infringement. You run it at your own risk, and you are responsible for the
media you give it and for the network you put it on.

**owner to confirm:** the limitation of liability clause, its wording and its scope.

## Availability and support

There is no service level. Releases are cut when they are ready, support is the routes
`.github/SUPPORT.md` names, and no response time is promised.

**owner to confirm:** whether a paid support tier or any response commitment exists.

## Payments and refunds

Nothing in this repository takes a payment, so there is nothing to refund today. If a paid tier is
ever offered, the seller, the merchant of record, the refund window and the cancellation terms have
to be stated here before the first payment is taken - `docs/PAID-PLANS.md` records the options.

**owner to confirm:** whether a paid tier ships, who the merchant of record is, and the refund and
cancellation terms.

## Privacy

`docs/PRIVACY.md` states what is stored and which outbound requests the software makes. These terms
do not repeat it; where the two speak to the same thing, the policy is the specific statement.

## Changes to these terms

A change to this page ships with the change to the software it describes, in the same release, and
the changelog names it. A version of the terms that is in force carries its effective date at the
top of this file, as `docs/PRIVACY.md` does.

## Governing law

The software is not sold and there is no account to contract with, so there is no natural forum for
a dispute. Naming one is a decision this repository cannot make.

**owner to confirm:** the governing law, the jurisdiction and the venue, if this page is to name any.

## Contact

Open an issue on the repository, or use the private route `SECURITY.md` names for a security report.
