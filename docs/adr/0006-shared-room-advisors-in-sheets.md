# Store Shared Room Advisors in a Lazy RoomAdvisors Tab Writable by Teachers and Admins

- **Status**: accepted

We chose to store homeroom advisor selections (Advisor 1 and Advisor 2 teacher IDs and fallback manual names, keyed by `term_id`, `grade_level`, and `room`) in a lazy-created `RoomAdvisors` tab in Google Sheets and allow any authenticated Teacher or Admin to save them directly from the Student Score Report screen, rather than keeping them in browser-local `localStorage` or restricting writes to Admins. Keeping room advisors in `localStorage` forced staff to re-enter advisor names whenever switching computers or when Admins printed reports school-wide, while restricting writes to Admins would undermine the low-maintenance workflow established in ADR 0004. Preserving ADR 0004's open read access for printing while sharing advisor metadata in Google Sheets lets one teacher or admin configure a classroom once so every device renders consistent names and electronic signatures.
