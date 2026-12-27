# Using the web UI

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-27
> Conflicts with this document are defects. Fix them here first.

This guide covers the screens that the browser and the desktop application
share. For what only the desktop has, such as its embedded server, see
[../desktop-gui/user.md](../desktop-gui/user.md).

## Before you start

You need a `qrdbd` built with the web UI, its `https` address, and a client
certificate that the server issued, or an invitation to get one.

## Open the web UI

A `qrdbd` built with the web UI serves it. A default build does not. Open your
server's `https` address in a browser.

A sealed server, or one that has not been set up, does not serve the page. Set
it up with `qrdb init`, or unseal it with the `qrdb` command line, first.

To run the UI from a clone of this repository, see
[engineering.md](engineering.md#build).

When the page comes from somewhere else, such as the development server, a
server that has not been set up opens a setup wizard:

1. Choose the encryption barrier: none, a passphrase, or Shamir.
2. For Shamir, enter each share holder's details and certificate request.
3. Set the Security Officer PIN and the user PIN, and choose the first admin's
   credential: a certificate request or a certificate you already have. Do not
   choose the generated key in a browser: the page does not show or save the
   key, so you could not sign in as that admin.
4. On the last page, save the certificates it shows. For Shamir, give each
   holder their certificate. Each holder must then claim their envelope with
   `qrdb barrier officer claim` before it expires, 24 hours by default. A
   holder who misses it needs a rekey.

## Sign in

There is no user name or password. In a browser, your client certificate signs
you in.

If you see **Sign-in Required**, your browser sent no certificate:

1. Get your certificate from an administrator, as a `.p12` file with its
   password. If you were sent an invitation, choose **Redeem an invitation**.
2. Install the file in your system's certificate store. Firefox imports it
   under Settings, Privacy and Security, Certificates.
3. Return to the page and choose **Retry**. Restart the browser if it does not
   offer the certificate.

To redeem an invitation you need the tenant ID, the token and a certificate
request (CSR) made with your own key. You get a certificate in PEM form, not a
`.p12` file. Combine it with the private key that made the request into a
`.p12` file, then install that file.

## Find your way

- The **rail** on the left lists the pages. Most pages the server refuses you
  are not listed. A few, such as **Metrics** and **Auth Factors**, are listed
  without asking the server first.
- **Ctrl-K** (Cmd-K on a Mac) opens the command palette. Type part of the name
  of a page, a database or a command.
- The **breadcrumb** at the top shows the server and the page, and for an open
  database its tenant, if it has one, and its name. Click the database to
  change it, or the server when you have more than one.
- The **seal mark** at the top right shows whether the server is sealed. Click
  it for details. A server without a barrier shows **Not encrypted** instead.
- Every page has its own address, so you can bookmark it or send a link.

## See what needs your attention

**Home** shows the server's health and lists what needs a person: a sealed
server, shards without a leader, join requests, users waiting for activation
and failed backups. Each entry opens the page where you handle it.

## Unseal a server

A sealed server cannot read its data.

- **Passphrase**: enter it on the unseal screen or in **Seal Manager**.
- **Shamir**: the share holders each submit their share with
  `qrdb barrier quorum submit --op unseal`, naming their user name, envelope
  file and key. The unseal screen shows how many holders are needed when the
  server reports it, and continues by itself within a few seconds once enough
  have submitted. **Check again** checks at once.

A sealed server does not serve the web UI, so reloading its page fails until it
is unsealed.

If **Seal Manager** shows **Encryption Not Configured**, the server has no
barrier, so there is nothing to seal or unseal. You can set one up there,
unless the server runs with sealing disabled.

## Create a database

Choose **New Database**. The wizard asks for a name and engine type, storage, the
wire protocols and the encryption barrier, then shows a summary. On a cluster
of more than one node it also asks for the Raft settings, for the Raft backend
only. If the create fails, choose **Back**, correct the settings and send it
again. The wizard asks for a barrier passphrase again, because it kept none.

The barrier needs a File or Pebble backend with a data directory, set in the
storage step, and cannot be changed after creation:

- **Passphrase**: enter it twice. It is not kept or shown again, and you need
  it to unseal the database, so store it safely.
- **Shamir**: choose how many holders there are and how many must act
  together. The database is created sealed, and you then enrol each holder
  with the certificate request they made. When all are enrolled, choose
  **Initialize**. If you close the wizard first, finish in the database's
  detail view, under its share holders.

## Work with a database

Open a database from the rail. Each tool is a tab.

| Tab | Use it to |
|---|---|
| Data | browse, search and edit keys; swap a value only if it is unchanged; look at, restore and compact revisions; attach a lease |
| Collections | manage collections, their documents and indexes |
| Indexes | create, drop, query and scan secondary indexes |
| Transactions | run one set of operations if your conditions hold, and another if they do not |
| Batch | run many operations at once, or import a file with **Import data** |
| Watch | follow changes to a key or a prefix as they happen |
| Leases | grant, renew and revoke leases |
| Locks | acquire, extend and release named locks |
| Time series | write, query and aggregate points; set retention |
| Vectors | manage namespaces and their vectors; search, rebuild and compact the index |
| RAG | ingest documents and query them; hidden when the server reports no RAG service |
| Verifiable logs | create logs, append entries, prove inclusion and consistency, sign the head, rotate its key, expire bodies; shown when the server has the log service |
| SQL browser | run SQL; shown when MySQL or PostgreSQL is enabled for the database |
| Settings | see the database's details; change its SQL protocols, SQL concurrency and compaction |

Revisions work only for a database that keeps them.

## Administer a server

| To | Go to |
|---|---|
| create, scale, seal, unseal or drop a database; change its Raft and connection settings; manage its share holders | Databases |
| manage volume pools and see their tenants | Volume Pools |
| create, suspend or delete a tenant; set its quotas, entitlements, trust anchors and barrier | Tenants |
| invite a user; activate, suspend or delete one; bind certificates | Users |
| define roles, or restore the built-in ones | Roles |
| group users | Groups |
| write attribute-based policies | Policies |
| enrol, rotate or revoke a user's authentication factors | Auth Factors |
| issue, export or revoke certificates | Certificates |
| ask what an identity is allowed to do | Authorize |
| seal, unseal, change the passphrase, enable encryption; manage share holders and recovery keys | Seal Manager |
| store, rotate and read named credentials | Credentials |
| rotate, retire or rewrap a tenant's data keys | Tenant keys |
| add, promote or remove members; mint a join token; review join requests | Cluster |
| see shards and their replicas; start or stop a shard | Topology |
| plan and run a rebalance | Rebalance |
| create, verify, restore or delete a backup | Backups |
| search the audit log and verify its chain | Audit Log |
| watch server metrics | Metrics |
| list embedding models and embed text | Embeddings |
| change the theme, see the version, disconnect | Settings |
| see your own permissions | My permissions |

Cluster, Topology and Rebalance appear on Raft servers only.

## Use another server from the browser

Choose **Add server** in the rail. Choose the REST transport first, because
changing the transport resets the address. Then enter the server's `https`
address and choose **Connect**. The browser calls that server directly, so the
server must allow requests from this page's origin (CORS), and your browser
must hold a certificate that the server accepts.

## Troubleshooting

**A page is missing.** The server refused your certificate's user the read
behind it. **My permissions** shows what you hold. Cluster pages also need a
Raft server.

**The page shows only the Seal Manager.** The node is unsealed, but a cluster
seal holds it. Complete the cluster unseal there.

**Tenant keys refuses every action.** The server may have no key directory
configured. The page shows the server's reason.
