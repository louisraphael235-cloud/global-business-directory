# GBD clean rebuild — isolated preview

This folder is a separate first-stage design prototype for Global Business Directory.

## Safety
- This work is on branch `rebuild/gbd-clean-start`, not `main`.
- The existing live website, Firebase project, production data, domain, and hosting configuration have not been changed.
- No existing production secrets or API keys are included here.

## What is included
- Responsive, mobile-first purple/yellow/white community interface.
- Preview navigation for Home, Discover, Directory, Alerts, Messages, and Profile.
- Local-only sample post and chat interactions.
- Basic PWA manifest and service worker shell.

## Important limitations
This is a visual and interaction prototype only. Authentication, real database persistence, business approval, secure admin roles, image storage, real-time messaging, notifications, calls, and payments are not connected. Sample people, businesses, reviews, and conversations are fictional examples.

## Next engineering stages
1. Review the prototype on phone and desktop.
2. Agree the screen flows and data model.
3. Build authentication and role-aware access.
4. Add business listings, posts, reviews, follows, and moderation.
5. Build real messaging with delivery/error states and two-account tests.
6. Add notifications and optional calling after core flows are stable.
7. Configure a separate preview deployment and test it before any production migration.

Do not point this prototype at the production Firebase project. Use a separate development Firebase project if/when backend integration begins.