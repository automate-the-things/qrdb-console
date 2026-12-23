# Using the desktop application

> **Status: NORMATIVE** · Scope: qrdb-console · Last verified: 2026-12-23
> Conflicts with this document are defects. Fix them here first.

The desktop application has the same screens as the web UI. This guide covers
what only the desktop has. For everything else, see
[../gui/user.md](../gui/user.md).

How to install the application, when it opens a window and how to configure it
is documented in [go-qrdb](https://github.com/automate-the-things/go-qrdb).

## First start

With no saved server, **Add Server** opens by itself. Choose one of:

- **Create embedded server**: run a server inside the application.
- **Connect to server**: use a server that is already running.
- **Redeem invitation**: get your certificate from an invitation.

## Create an embedded server

1. Enter a name and choose a standalone server or a cluster member. For a
   cluster member, choose how it finds the others.
2. Choose the encryption barrier: none, a passphrase, or Shamir. For Shamir,
   enter each share holder's name, role and certificate request.
3. Choose the first admin's credential: a certificate request, a certificate
   you already have, or a generated key. Use a generated key only for
   evaluation.
4. Check the summary and apply.

At the end you see the admin's certificate, the holders' certificates and, for
a generated key, the file it was saved to. Keep them: you need them to
administer the server.

An embedded server keeps its data and its barrier on your machine. Treat your
machine as a server, including for backups.

**Add Server** also shows whether the embedded server is running, and lets you
stop it, restore its saved configuration or clear it.

## Connect to a running server

Enter a name, a transport and an address, then the paths of the CA file, your
certificate and your key. The server gives you the permissions of that
certificate's user.

## Control a local server process

With an external server selected, **Daemon** under Operations starts, stops and
restarts `qrdbd` on this machine and shows its log. It is not shown for an
embedded server.

## Import a file

In a database's **Batch** tab, **Import data** takes the path of a file on your
machine.

## Troubleshooting

**There is no user name or password box.** Your certificate signs you in. If
you cannot connect, check the certificate, key and CA paths of the server.

**The server is sealed.** Unseal it in **Seal Manager**. With Shamir, the share
holders submit their shares with the `qrdb` CLI.

**"Server needs initialization".** The server was never set up. Set it up with
the CLI, or open its address in a browser, where the setup wizard starts.
