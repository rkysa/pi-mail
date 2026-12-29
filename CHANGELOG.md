# Changelog

## Unreleased

- First version: one Agentic Inbox mailbox per project. New email arrives in pi-inbox and is marked read on the server once it is read or dismissed there.
- Agents can send email within the project's sending rules: by default, replies go only to the original sender, and new emails need your approval unless the address is on your list.
- `/mail setup` sets the server, access token, mailbox and rules, and `/mail rules` changes the rules later.
- A `mail` skill tells the agent how to read, answer and write email.
