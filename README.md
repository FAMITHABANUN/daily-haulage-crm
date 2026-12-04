# Daily Haulage CRM (Supabase edition)

Multi-user CRM: leads, team logins, tasks, daily logs, dashboard.
Frontend = one static page. Backend = Supabase (Postgres + Auth + a small Edge Function).

## Files
- `index.html`  the app (login + all screens)
- `config.js`   YOUR Supabase URL and anon key (edit this)
- `supabase/schema.sql`  tables, roles, security rules (run once)
- `supabase/functions/manage-user/index.ts`  lets the admin create/update logins
- `vercel.json` security headers for Vercel

## Roles
- **admin**: sees and edits everything, creates users, assigns leads/tasks.
- **employee / intern**: sees only their own leads, tasks and logs; adds leads (assigned to themselves), updates task status, adds daily logs.
These rules are enforced inside the database (Row Level Security), not just in the page.

## Setup (about 30 minutes)

### 1. Create the Supabase project
supabase.com > New project. Choose a region near you (e.g. Mumbai), set a database password and save it.
For real business use choose the Pro plan (the Free plan pauses after a week of inactivity and has no automatic backups).

### 2. Run the SQL
Dashboard > SQL Editor > New query > paste all of `supabase/schema.sql` > Run. It should finish with "Success".

### 3. Create YOUR admin login
Dashboard > Authentication > Users > Add user > Create new user.
- Email: `admin@dailyhaulage.local` (or your real email)
- Password: a strong one
- Tick **Auto Confirm User**
The first user ever created automatically becomes the admin.
You will sign in with the username `admin` (or the full email if you used a real one).

### 4. Turn off public sign-up
Authentication > Sign In / Providers (or Settings) > turn OFF "Allow new users to sign up".
Only the admin should be able to create logins.

### 5. Deploy the user-management function
Easiest, no tools needed:
Dashboard > Edge Functions > Deploy a new function > name it exactly `manage-user` > paste the contents of `supabase/functions/manage-user/index.ts` > Deploy.
(Or with the CLI: `supabase login`, `supabase link --project-ref YOUR_REF`, `supabase functions deploy manage-user`.)
Leave "Verify JWT" on. The function checks that the caller is an admin.

### 6. Connect the page to your project
Dashboard > Project Settings > API. Copy:
- Project URL
- anon / public key
Paste both into `config.js`. Never put the service_role key anywhere in this folder.

### 7. Test locally (optional)
In this folder run `npx serve .` and open the address it prints. Sign in as admin, go to Team > Add user, create an intern, sign out, sign in as the intern and confirm they see only their own data.

### 8. Put it online (Vercel)
- Push this folder to a private GitHub repo, then vercel.com > Add New Project > import it. Framework preset: **Other**. No build command. Deploy.
- Or drag the folder onto app.netlify.com/drop.
Then add your domain (e.g. `crm.yourdomain.com`) under the project's Domains settings and add the DNS record Vercel shows.

## Daily use
- Add team: Team > Add user (username + password + role). Share the credentials privately.
- Staff leaves: Team > Edit > Status = Disabled. They are locked out immediately; their work stays.
- Forgot password: Team > Edit > type a new password.
- Back up: Leads > Export CSV regularly. Pro plan also keeps daily backups.

## Security notes
- The anon key in `config.js` is public by design; the database rules protect the data.
- Keep sign-up disabled. Use passwords of 8+ characters (longer is better).
- If you ever expose the service_role key, rotate it in Project Settings > API.

## Troubleshooting
- "Setup needed" on the login page: `config.js` not filled in.
- "Could not reach the user service": the `manage-user` function is not deployed or has a different name.
- Intern sees no leads: leads must be assigned to them (admin picks "Assigned executive") or created by them.
- Everything empty or "permission denied": the SQL in step 2 did not complete; run it again (it is safe to re-run).
