# Intake deploy files

The step-by-step server setup, in order, is in the deploy guide of the SessionDoctor website repository. This file explains the intake half.

## Files
| File | Where it goes on the server | Purpose |
|---|---|---|
| sessiondoctor-intake.service | /etc/systemd/system/ | Bun server as an unprivileged user, hardened |
| intake.env.example | /etc/sessiondoctor-intake/intake.env | runtime environment |
| egress.nft | loaded with nft, included from /etc/nftables.conf | outbound filter for the service user |
| release.sh | stays in the repo, run from your machine | build, stage, upload, switch, rollback |

## Where it lives: /interview/
The app is served at https://sessiondoctor.com/interview/. nginx strips the prefix and proxies to 127.0.0.1:3111. The build uses a base path (`VITE_BASE=/interview/`, set by release.sh): asset addresses start with /interview/assets/, and the browser calls /interview/event, /interview/scan, /interview/submit. The server itself is unchanged and still answers at /event, /scan, /submit, /assets. Without VITE_BASE the build is the same as before (base "/"). See DEPLOY-DECISIONS.md in the site repository for why.

## Release
```
VITE_CONTACT_EMAIL=hello@sessiondoctor.com VITE_CALL_URL=<booking link> sh deploy/release.sh deploy@your-server /opt/sessiondoctor-intake          # dry run
VITE_CONTACT_EMAIL=hello@sessiondoctor.com VITE_CALL_URL=<booking link> sh deploy/release.sh --go --restart deploy@your-server /opt/sessiondoctor-intake
sh deploy/release.sh --rollback --go --restart deploy@your-server /opt/sessiondoctor-intake
```
- The dry run builds, installs production dependencies from bun.lock into a temporary folder, checks that the server code loads, and prints every command it would run. It contacts nothing.
- VITE_CONTACT_EMAIL is required. VITE_CALL_URL empty means the exit screen shows a visible placeholder instead of a booking link; set it before launch. VITE_PACK picks the default pack when a link has no ?pack= (default restaurant; the site links always add ?pack=).
- A release holds server.ts, serve.ts, src/ (no tests), dist/, package.json, bun.lock, and node_modules. No source maps, no tests, no fixtures, no .env, no data.
- The running process keeps the old code until restarted. Use --restart (needs passwordless `sudo -n systemctl restart sessiondoctor-intake` for the deploy user) or restart by hand. Data in /var/lib/sessiondoctor-intake is outside the releases and is never touched by a release or a rollback.

## Environment (runtime)
| Variable | Production value | Why |
|---|---|---|
| PORT | 3111 | loopback only; the server binds 127.0.0.1 and nginx is the only caller |
| DATA_DIR | /var/lib/sessiondoctor-intake | the only writable path in the unit |
| STATIC_DIR | /opt/sessiondoctor-intake/current/dist | the built interview |
| ALLOWED_HOSTS | sessiondoctor.com | nginx passes the host without a port; the browser Origin is https://sessiondoctor.com, host part matches |
| TRUST_PROXY | 1 | exactly one proxy hop; nginx overwrites X-Forwarded-For with the address it sees (deploy/nginx/sd-proxy.conf in the site repository) |
| AUDIT_CACHE_SECONDS | unset (900) | Site Shaman cache lifetime in seconds; never longer than 3 hours. See docs/site-shaman-step2.md |
| RESEND_API_KEY, EMAIL_FROM | the sign-in mail values | Site Shaman report emails; with one missing, mail is off and the page says so |
| UNSUBSCRIBES_FILE | the owner app's unsubscribes.txt | read before every email; unreadable means nothing is sent, so the service user needs read access |
| MAIL_DAILY_MAX | unset (60) | all Site Shaman emails in 24 hours; keep it below the limit of the mail plan |
| MAIL_OUTBOX_DIR | absent | dry run: emails become text files; it wins over the key |
| SCAN_ALLOW_LOOPBACK | absent | dogfood only; the unit also unsets it |
Server code reads the client address from the last X-Forwarded-For entry when TRUST_PROXY=1 (server.ts, clientOf). With nginx overwriting the header there is one entry and it is the TCP peer. If the app were ever reachable without nginx (a firewall hole on port 3111), anyone could send a header and pick the rate-limit bucket. Keep 3111 bound to loopback.

## Egress filter (egress.nft): why and how
The scanner opens connections to addresses chosen by strangers. src/scan/safety.ts blocks private, loopback, link-local, and metadata ranges and pins each connection to the checked address. If that code has a hole, the filter still refuses: the kernel drops packets from the service user to RFC1918, loopback (except the DNS stub), link-local (cloud metadata 169.254.169.254), carrier-grade NAT (100.64.0.0/10, includes 100.100.100.200), multicast, the Azure WireServer, and the IPv6 equivalents. It allows only TCP 80 and 443 and DNS, and replies on connections nginx opened.
- Check the syntax on the server: `nft -c -f egress.nft`. Then load it: `nft -f egress.nft`. To keep it after a reboot, include it from /etc/nftables.conf and enable nftables.
- DNS: the file allows the systemd-resolved stub 127.0.0.53. Check `cat /etc/resolv.conf`. If it names another server, edit the two `127.0.0.53` lines to that address (placed before the private-range drop, so a private resolver works).
- Test as the service user, after loading: `sudo -u sessiondoctor-intake curl -m 5 http://169.254.169.254/` and `... http://127.0.0.1:22/` must fail, `... https://example.com/` must work. (curl is only a test tool here.) A blocked address shows as a timeout or a refused connection.
- iptables instead of nftables (same idea, per user id):
```
iptables -N SD_INTAKE_OUT
iptables -A SD_INTAKE_OUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A SD_INTAKE_OUT -d 127.0.0.53 -p udp --dport 53 -j ACCEPT
iptables -A SD_INTAKE_OUT -d 127.0.0.53 -p tcp --dport 53 -j ACCEPT
for n in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.0.0.0/24 192.168.0.0/16 198.18.0.0/15 224.0.0.0/3 168.63.129.16; do iptables -A SD_INTAKE_OUT -d $n -j DROP; done
iptables -A SD_INTAKE_OUT -p tcp -m multiport --dports 80,443 -j ACCEPT
iptables -A SD_INTAKE_OUT -j DROP
iptables -A OUTPUT -m owner --uid-owner sessiondoctor-intake -j SD_INTAKE_OUT
```
  and the same with ip6tables for ::1, fc00::/7, fe80::/10, ff00::/8, ::ffff:0:0/96, 64:ff9b::/96, 64:ff9b:1::/48, 2001::/32, 2001:db8::/32, 2002::/16. Save with the distribution's persistence package.
- Hosting providers may also offer a security-group or cloud firewall egress rule; that is a good third layer if available, and it does not replace the host rule.

## systemd unit notes
- Not set: MemoryDenyWriteExecute (Bun's JIT needs writable and executable memory).
- `bun --no-install`: the runtime never downloads anything at start.
- Run `systemd-analyze security sessiondoctor-intake` after the first start and read the exposure list. If the service fails to start with SystemCallFilter, look in `journalctl -u sessiondoctor-intake` for the blocked call and `journalctl -k | grep -i seccomp`; this was not run on a real server (see DEPLOY-DECISIONS.md, "Not verified").
- MemoryMax=512M and TasksMax=256 are starting values.

## Data and deletion
Data files are /var/lib/sessiondoctor-intake/events.jsonl and submissions.jsonl (mode 0600 through UMask=0077, directory 0700). The deletion procedure is in do-it-again.md ("Contact for deletion requests"): stop the service, edit, start. Back up this directory like any other customer data and keep the backup within the same deletion promise. Each file stops accepting rows at 10 MiB (507).
