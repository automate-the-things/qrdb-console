# Using the desktop application

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

The desktop application has the same screens as the web UI. This guide covers
what only the desktop has. For everything else, see
[../gui/user.md](../gui/user.md).

This repository holds only the application's screens. You cannot download or
build the application from it. The application's own code is in
[go-qrdb](https://github.com/automate-the-things/go-qrdb), whose releases do not
include the desktop application.

## First start

With no saved server, **Add Server** opens by itself. Choose one of:

- **Create embedded server**: run a server inside the application. It is shown
  only if your copy of the application supports it.
- **Connect to server**: use a server that is already running.
- **Redeem invitation**: get your certificate from an invitation.

## Create an embedded server

**This setup does not complete with go-qrdb v0.59.10-alpha.** That version needs
a security officer PIN and a user PIN to initialize a server, and the wizard
does not send them. The setup stops at the initialization step with an SO PIN
error. The server stays in your saved servers; delete it before you try again
with the same data directory.

1. Enter a name and choose a standalone server or a cluster member. A cluster
   member runs as a single node: the application does not use the discovery
   settings. Enter the data directory as an absolute path, because `~` is not
   expanded.
2. Choose the encryption barrier: none, a passphrase, or Shamir. For Shamir,
   enter each share holder's name, role and certificate request.
3. Choose the first admin's credential: a certificate request, a certificate
   you already have, or a generated key. Use a generated key only for
   evaluation.
4. Check the summary and select **Create server**.

At the end you see the admin's certificate, the holders' certificates and, for
a generated key, the file it was saved to. Keep them. The application itself
does not need them to open its embedded server. Then select **Continue to
server**.

An embedded server accepts no network connections, so the `qrdb` CLI cannot
connect to it. Holders cannot claim their shares from it with
`qrdb barrier officer claim`.

An embedded server keeps its data and its barrier on your machine. Treat your
machine as a server, including for backups.

**Add Server** also shows whether the embedded server is running, and lets you
stop it, start it from its saved configuration (**Restore saved config**) or
clear that configuration.

## Connect to a running server

Enter a name, a transport and an address, then the paths of the CA file, your
certificate and your key. The server gives you the permissions of that
certificate's user.

## Control a local server process

With an external server selected, **Daemon** under Operations starts, stops and
restarts `qrdbd` on this machine and shows the end of its log. To start or
restart it, give the path of its configuration file; `/etc/qrdb/qrdbd.yaml` is
filled in. The application stops only a `qrdbd` that it started itself since it
was opened, and stops that one when you close it. The page is not shown for an
embedded server.

## Import a file

In a database's **Batch** tab, **Import data** takes the path of a file on your
machine.

## Troubleshooting

**There is no user name or password box.** Your certificate signs you in. If
you cannot connect, check the certificate, key and CA paths of the server.

**The server is sealed.** If it is the server you have open, unseal it in **Seal
Manager**. The application does not open another server that is already sealed,
so you cannot reach its Seal Manager here, and a sealed server does not serve
the web UI. Unseal an external server with the `qrdb` CLI. With Shamir, each
share holder submits their share with it.

**"Server needs initialization".** The server was never set up. Set it up with
the `qrdb` CLI. A server that is not set up does not serve the web UI.
