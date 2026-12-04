<p align="right"><a href="README.md">Русский</a></p>

# TaskFlow

**A task board for small teams.** See who is working on what, which tasks are ready for review, and what is due soon.

**[Try TaskFlow ↗](https://fanatat.github.io/taskflow/)** · On the Russian-language sign-in screen, choose «Участник» (Member) or «Администратор» (Administrator).

![TaskFlow board with four columns and demo tasks](docs/screenshots/board.jpg)

- **Members** create tasks, move cards across the board, leave comments and restore archived tasks.
- **Administrators** manage accounts and API access. The server checks permissions.

The demo uses a shared test board. Use fictional tasks when trying it out.

## Run locally

Use Node.js 22.12 or later. Run `npm start` and open the [local board](http://127.0.0.1:5173). The embedded database starts with sample tasks.

React · TypeScript · Hono · PostgreSQL. [Setup, tests and API in Russian](docs/DEVELOPMENT.md).
