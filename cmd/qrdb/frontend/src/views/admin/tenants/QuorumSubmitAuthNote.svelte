<!--
  Copyright (c) 2026 Jeremy Hahn
  Copyright (c) 2026 Automate The Things, LLC

  This file is part of qrdb-console.

  qrdb-console is dual-licensed:

  1. GNU Affero General Public License v3.0 (AGPL-3.0)
     See LICENSE file or visit https://www.gnu.org/licenses/agpl-3.0.html

  2. Commercial License
     Contact licensing@automatethethings.com for commercial licensing options.

  QuorumSubmitAuthNote: what a holder adds to the "qrdb tenant barrier-quorum
  submit" command of a tenant sheet when the server has authentication on.
  The command's own --key opens the envelope; it does not sign the holder in.
-->
<script lang="ts">
  const HOLDER_OPTIONS = "--cert-file <cert> --key-file <key>";
  const SERVER_OPTIONS = "--server <url> --ca-file <ca-cert>";
</script>

<p class="text-xs text-lichen" data-testid="quorum-submit-auth-note">
  With authentication on, the command also needs the holder's own certificate and key for the
  connection, right after <span class="font-mono">qrdb</span>:
  <span class="font-mono">{HOLDER_OPTIONS}</span>. To name the server and the CA that signed its
  certificate, add <span class="font-mono">{SERVER_OPTIONS}</span> there too.
</p>
