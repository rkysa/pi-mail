# pi-mail

Connects an [Agentic Inbox](https://github.com/cloudflare/agentic-inbox) mailbox to the [pi](https://pi.dev) coding agent. New email arrives in [pi-inbox](https://github.com/rkysa/pi-inbox), which wakes the agent when it is idle. The agent answers with the tools of Agentic Inbox's own MCP server, within the sending rules you choose.

## Install

```bash
pi install npm:@ranalubis/pi-inbox
pi install npm:@ranalubis/pi-mail
```

Use pi-inbox 0.2.0 or later.

## Set up a mailbox

Before you start, you need:

- an Agentic Inbox server behind Cloudflare Access, with a service token that is allowed to use it
- a mailbox for the project, created on the server's web page. Use one mailbox per project, on one computer at a time
- to send email: the domain onboarded under **Compute > Email Service > Email Sending** in Cloudflare. On the Workers Free plan you can write only to verified addresses

Then start pi in the project's primary checkout, in the session that owns the inbox, and run `/mail setup`. It asks for:

1. **Server address**, such as `https://inbox.example.com`.
2. **Access client ID and secret.** Enter the value, or `!command` to read it from a password manager each time, for example `!security find-generic-password -a pi -s agentic-inbox-client-secret -w`. The secret is hidden while you type.
3. **Mailbox**, chosen from those on the server.
4. **Sending rules**, see below.

The token is checked before anything is saved. Run setup again to change something; an empty answer keeps the saved value.

The server address and token are shared by your projects, in `~/.pi/agent/mail/server.json`. The mailbox and rules are in `~/.pi/agent/mail/<project>-<hash>/mailbox.json`. Both are outside the repository and readable only by you.

Do not also add the server to `mcp.json`: the sending rules would not apply to that entry.

## Sending rules

| | Choices |
|---|---|
| **Replies** | **Send without asking, only to the original sender** (default) · Ask me before every reply · Drafts only |
| **New emails** | **Ask me first, except for addresses I approve** (default) · Drafts only |
| **Approved addresses** | None by default. Addresses (`ana@example.com`) or whole domains (`@example.com`, without subdomains) |

- A reply follows the email's `Reply-To` address. If that is in a different domain than the sender, and you have not approved it, pi asks you first.
- When pi asks, it shows the recipient, subject and text. If the text would hide part of the HTML, such as an image, it shows the full HTML.
- Where nobody can be asked, for example in print mode, an email that needs approval is not sent.
- Email is always sent from the project's mailbox. Other mailboxes and deleting are blocked.

**These rules guide the agent; they are not a security barrier.** The access token opens every mailbox on the server, and an agent with shell access could read the token and call the server itself.

## Commands

| Command | What it does |
|---|---|
| `/mail` | Show the mailbox and the sending rules |
| `/mail setup` | Set the server, access token, mailbox and sending rules |
| `/mail rules` | Change the sending rules |
| `/mail connect` | Connect again and check for new email |
| `/mail disconnect` | Stop receiving email in this session |
| `/mail forget` | Remove this project's mailbox settings, and the shared token if you choose |

## How it behaves

- **It follows the inbox.** Only the session that owns the project's inbox connects.
- **It checks every minute**, and right after connecting. Unread email that came in while pi was closed still arrives.
- **An email you open first does not arrive.** If you read it on the web page before pi checks, it is no longer unread.
- **Only the Inbox folder counts.** Email in Spam arrives if you move it to the Inbox while it is unread.
- **Read state is kept in step.** Reading or dismissing an email in the inbox marks it read on the server, and marking it unread marks it unread there.
- **Links are kept.** HTML is turned into text with the link addresses in it.
- **Attachments are listed by name.** Open them on the web page.
- **The server may change what agents write.** Agentic Inbox runs text from agents through an AI check before it sends or saves it, which may remove lines. It also limits each mailbox to 20 sent emails an hour and 100 a day.

The package includes a `mail` skill with the agent's working rules. Your own instructions and the project's `AGENTS.md` override them.

## Develop

```bash
npm install
npm run typecheck
npm run test:coverage
npm run test:integration
npm pack --dry-run
```

The integration tests run a real pi session with a scripted model and the published pi-inbox, against a fake Agentic Inbox server.

### Releasing

Publish a GitHub release from `main` with a tag such as `v0.2.0`. `.github/workflows/release.yml` runs the tests and publishes that version to npm. The version always comes from the tag; the one in `package.json` is replaced during publishing and does not need a bump. Pre-releases (`v0.2.0-beta.1`, or the pre-release checkbox) go to the npm `next` tag, so normal installs do not pick them up; `next` moves to the released version even if it is older. Stable versions are published without an explicit tag, and npm refuses one older than the newest on npm instead of making it `latest`.

npm accepts the workflow as a [trusted publisher](https://docs.npmjs.com/trusted-publishers), so there is no npm token to store or rotate. Trusted publishing can only be set up once the package exists on npm. For the first release, publish from a local checkout with `npm login` followed by `npm publish`, using your 2FA. Then, once, on npmjs.com under the package's **Settings → Trusted Publisher → GitHub Actions** (or with `npm trust github @ranalubis/pi-mail --file release.yml --allow-publish`), choose organization `rkysa`, repository `pi-mail`, workflow filename `release.yml`, no environment, and allow `npm publish`. npm drops this setup if nothing is published within 2 days of creating it. Use GitHub releases from then on.
