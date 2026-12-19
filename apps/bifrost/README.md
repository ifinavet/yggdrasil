# 🌈 Bifrost

Bifrost is the official admin dashboard and backend for [ifinavet.no](https://ifinavet.no). It serves as the central hub for managing content, events, job listings, and other administrative tasks for the student organization IFIs Navet.

## ✨ Features

-   **Content Management:** Easily create, edit, and delete resources and articles.
-   **Event Management:** Organize and manage all Navet events, including registrations.
-   **Job Listings:** A dedicated section for companies to post job opportunities for students.
-   **Company Database:** Keep track of partner companies and their information.
-   **Student Overview:** View and manage student members.

## Interview scheduling

Select calendars for at least two interviewers. New interviews need 48 hours of notice. The buffer blocks the panel's calendars after the candidate leaves. Add extra rooms in settings, separated by commas, to run parallel interviews with separate pairs. Reserve the rooms separately.

Finding times preserves manual room assignments and published interviews. Changes to published rooms notify the candidates. Drafts stay private until approval.

## Admissions decisions

In Opptak, filters change the visible list. Changing rounds affects all submitted applications. Review the hidden count before continuing. An unsent rejection leaves published interviews and reminders active. Queuing a decision locks rejections. Reminders continue until the decision is available in Hugin. If email delivery fails, follow up through another verified channel and ask the applicant to check Hugin. A resubmitted application returns to review.

If another interviewer saves notes during an edit, compare the saved text with the draft and merge or discard the draft. Closing the intake permanently removes applications and notes. Check unresolved decisions, pending offers and upcoming interviews before confirming.

Deploy Convex and Bifrost from the same revision. If a release or rollback interrupts a round change or early closure, restore both versions together, reload Bifrost and check the candidate list and outstanding work before retrying. Automatic cleanup still runs at the retention deadline.

## Project Structure

```
.
├── src
│   ├── app
│   │   ├── (admin-pages)   # Admin-specific pages and layouts
│   │   ├── events          # Event-related pages
│   │   ├── job-listings    # Job listing pages
│   │   ├── profile         # User profile pages
│   │   └── resources       # Resource management pages
│   ├── components          # Reusable React components
│   ├── constants           # Schemas and constants
│   ├── hooks               # Custom React hooks
│   ├── lib                 # Core logic and zustand
│   └── utils               # Utility functions
└── ...
```

## 🚀 Getting Started

To get a local copy up and running, follow these steps.

### Prerequisites

-   [Node.js](https://nodejs.org/en/) (v20 or later)
-   [pnpm](https://pnpm.io/)

### Installation

1.  **Clone the repository:**

    ```bash
    git clone https://github.com/ifinavet/yggdrasil.git
    cd yggdrasil/apps/bifrost
    ```

2.  **Install dependencies:**

    ```bash
    pnpm install
    ```

3. **Set up environment variables:**

   Set `APP_ENV=local` for local development with mocked authentication. See the [repository README](../../README.md) for details.

   To use real services (Clerk, PostHog, a hosted Convex deployment), copy the variables from `.env.example` into a `.env.local` file in this directory and leave `APP_ENV` unset.

4.  **Run the development server:**

    ```bash
    pnpm dev
    ```

    Open [http://localhost:3001](http://localhost:3001) with your browser to see the result.

## 🛠️ Technologies & Packages

Bifrost is built with a modern tech stack, including:

-   **[Next.js](https://nextjs.org/):** The React framework for production.
-   **[React](https://react.dev/):** A JavaScript library for building user interfaces.
-   **[TypeScript](https://www.typescriptlang.org/):** A typed superset of JavaScript.
-   **[Convex](https://www.convex.dev/):** The backend for the application.
-   **[Clerk](https://clerk.com/):** User management and authentication.
-   **[Tailwind CSS](https://tailwindcss.com/):** A utility-first CSS framework.
-   **[Shadcn/ui](https://ui.shadcn.com/):** Re-usable components built using Radix UI and Tailwind CSS.
-   **[Tiptap](https://tiptap.dev/):** A headless wrapper around ProseMirror for building rich text editors.
-   **[Zod](https://zod.dev/):** A TypeScript-first schema declaration and validation library.

## 🙌 Contributing

Read the [README.md](/README.md) at the root of the project.
