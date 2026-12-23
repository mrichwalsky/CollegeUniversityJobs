# Design brief: College & University Careers

## Start here: the request

Design a clean, fast, easy-to-use interface for **College & University Careers**, a job board for higher education. A visitor should be able to land on the site, find relevant jobs, judge them quickly, and click through to the school's own site to apply.

Design these screens, each at mobile (390px) and desktop (1280px):

1. Home
2. Search results, with filters
3. Job detail
4. School page
5. Schools directory
6. State page
7. States directory
8. Not found

Start with **Search results and Job detail**. The job row and job facts you settle there carry over to the other screens. Use the sample content in section 8, not lorem ipsum, and include the sparse and awkward examples. The rest of this document covers what the site does, what data exists, and what can't be built.

---

## 1. The product

- Lists openings from 75 colleges and universities in 20 states. Ohio and Wisconsin have the most schools (12 and 13).
- Jobs come directly from each school's hiring system, several times a day. Nobody posts jobs on the site by hand.
- Covers everything a campus hires for: faculty, adjuncts, administrators, coaches, nurses, IT, dining and student workers.
- Applications happen on the school's site. We never collect them.
- No accounts, no ads, no employer logins.

**Why use this over a big job board:** it's only higher ed, listings come from the source, and there's nothing to sign up for. The design should make those three things obvious without a marketing section.

## 2. Who uses it

| Visitor | What they want | What helps |
|---|---|---|
| **Staff job seeker** (admissions, IT, finance, student affairs) | Jobs near home, full-time, pay if listed | State filter, clear location and type |
| **Faculty candidate** | Their discipline, anywhere | Strong keyword search, readable long titles |
| **Adjunct or part-time seeker** | Nearby schools hiring now | State and school pages, type filter |
| **Someone from Google** | One specific job | A job page that works as a landing page, with paths to similar jobs |

Google for Jobs is a planned source of traffic, so treat the job page as a front door, not the end of a path.

## 3. Principles

1. **Search first.** It's the main action on Home and within reach everywhere else.
2. **Easy to scan.** Title, school and location should read at a glance down a long list.
3. **Missing data looks normal.** Many jobs have only a title, school, location and date. Leave out what's missing; no "N/A" and no empty slots.
4. **One clear action per job page:** go to the school's site to apply.
5. **Calm and trustworthy.** Closer to a good library catalog than a recruiting startup.

## 4. The data

This matters more than anything else here. Different hiring systems supply different fields:

| Field | PeopleAdmin (33 schools) | InterviewExchange (28 schools) | Workday (14 schools) |
|---|---|---|---|
| Title, school, link | Yes | Yes | Yes |
| Location | School's city only | Yes | Yes, sometimes several |
| Posted date | Yes | Yes | Usually |
| Job type | **No** | Usually | Usually |
| Category | **No** | Usually | **No** |
| Pay | **No** | Sometimes | **No** |
| Closing date | **No** | Rarely meaningful | Sometimes |
| Description | Varies widely | **Cut off by the source, about 700 characters** | Full |

From a sample of 754 live jobs at 18 PeopleAdmin and InterviewExchange schools (December 2026; Workday not sampled):

- **Pay** appeared on 130 jobs, about 1 in 6.
- **Closing dates** are often fake: 282 of 351 InterviewExchange jobs "close" on January 1, 2050. The site now treats those as having no closing date.
- **Job types are inconsistent:** "Full-time", "Full Time Exempt", "Full-time Non-Exempt", "Hourly", "Adjunct".
- **Categories are inconsistent:** "Faculty", "Academic / Faculty", "Administrative and Professional", and internal labels such as "CSEA".
- **Jobs can be old.** Half were posted more than 81 days ago and 1 in 10 more than 17 months ago. Many are standing adjunct pools. Show the date plainly, without "New!" pressure.
- **Titles** go from one word ("Bursar") to 160 characters. Some are ALL CAPS.

### Design consequences

- The job row has to look good with 3 facts or 7.
- Filtering by Type or Category hides every job that lacks that field, including all jobs from 33 schools. **State and School are the reliable filters**, so make them primary. Type and Category are secondary, with a short note such as "Some schools don't list this."
- Pay deserves emphasis when present, but its absence shouldn't look like a fault.
- Design for grouped types: Full-time, Part-time, Adjunct, Temporary/Contract.

## 5. Site structure

```
Home  /
├── Search           /search/?q=...
├── Schools          /schools/
│   └── School       /schools/ashland-university/      50 jobs per page
├── States           /states/
│   └── State        /states/ohio/                     50 jobs per page
└── Job              /jobs/<job-name>/   →  school's own site
```

Header: site name, Search, Schools, States. Footer: where listings come from, and a reminder to apply on the school's own site.

## 6. Screens

### Home
**Job:** start a search in seconds.
- Heading with live job and school counts
- Large search box and button
- Browse by state, with counts
- Newest jobs (30 today; fewer is fine), linking to more
- Browse by school: a way in, not all 75

### Search results
**Job:** narrow hundreds of jobs to a handful.
- Search box holding the current query
- Result count, and active filters as removable chips with "Clear all"
- Filters: State, School, then Type. Show counts. School needs its own type-to-find box, since there are 75.
- Desktop: filters in a row above the results, not in a sidebar. Mobile: a "Filters" button showing how many are active, opening a full-height sheet with "Show results".
- Results use the standard job row, 20 at a time, with "Load more"
- **States to design:** nothing typed yet, loading, results, no results (suggest removing a filter or browsing by state), search failed to load, JavaScript off (link to Schools and States)

### Job detail
**Job:** help someone decide, then send them to apply.
- Breadcrumb or link back to the school (visitors from Google have no "back")
- School logo and name, then title
- Facts: location, type, category, pay, posted, closes. Only those that exist.
- Main button: **"View and apply on Ashland University's site"**, marked as opening a new tab. Keep it reachable on long pages: a sticky bar on mobile, a side panel on desktop. It must handle a name like "California Institute of Integral Studies".
- Description, at a comfortable reading width
- For cut-off descriptions, a clear ending: "This is a preview. Read the full posting on the school's site."
- More jobs at this school (about 5), and a link to jobs in the state

The description is the school's HTML with styling removed. It may contain paragraphs, lists, h2–h4 headings, links and tables, often messy: bold text used as headings, stacked line breaks, wide tables. Design typography that holds up, with tables that scroll sideways on mobile.

### School page
**Job:** show everything open at one school.
- Logo, name, city and state, number of open jobs
- Job rows without the school name or logo, since they'd repeat
- Pages of 50: "Newer", "Page 2 of 3", "Older"
- Link to other jobs in the state

We have no school descriptions, photos or rankings, so don't leave room for them.

### Schools directory
**Job:** find a school quickly.
- 75 schools now, and growing. Logo, name, city and state, job count.
- Type-to-filter box, plus grouping by letter or state
- Only schools with open jobs appear

### State page and States directory
- **State:** heading, job and school counts, links to that state's schools, job rows, pages of 50
- **Directory:** states with counts. Many states have one school, and 30 have none, so prefer a tidy list to a mostly empty map.

### Not found
Usually someone following a link to a filled job. Say the posting has probably closed, then offer search, schools and states. The page can't know which job it was, so keep it general.

## 7. What can and can't be built

The site is made of plain pre-built pages (Astro). Search runs in the visitor's browser (Pagefind). No server handles requests.

**Works today**
- Keyword search, including by school or state name; filters for state, school and job type, with counts
- School, location, type, pay and date in search results
- Sort by best match or newest
- Links that keep the search and filters
- Grouped job types, and no fake 2050 closing dates
- All the pages above, except the additions listed next

**Fine to design, needs a modest amount of building**
- A category filter (removed for now: schools' category labels are too inconsistent)
- Filter box on the Schools directory
- "More jobs at this school" on job pages; school links on state pages

**Don't design these**
- Accounts, profiles, resumes or applying on our site
- Email job alerts
- Employer dashboards or posting a job
- "Near me", distance or map search (we have city names, not coordinates)
- Remote filter, salary filter, school ratings, applicant counts (no reliable data)

## 8. Sample content

Titles and schools are real. Other details and all counts are placeholders for the design.

| Title | School | Location | Type | Category | Pay | Posted | Tests |
|---|---|---|---|---|---|---|---|
| Admissions Counselor | Concord University | Athens, WV | – | – | – | Dec 15, 2026 | Sparse, the most common case |
| Assistant Athletic Trainer | Berry College | Mount Berry, GA | Full-time | Staff | $48,000 – $54,000/yr | Dec 14, 2026 | Everything present |
| Bursar | Central State University | Wilberforce, OH | – | – | – | Dec 9, 2026 | Very short title |
| Core Faculty, Assistant or Associate Professor - PhD in Somatic Psychology | California Institute of Integral Studies | San Francisco, CA | Full-time | Faculty | $68,407 – $93,386/yr | Nov 2, 2026 | Long title and school |
| Adjunct Faculty Pool - Animation and Game Design, Illustration and Interactive Media | Fashion Institute of Technology | New York, NY | Adjunct | Faculty | $31.05 – $46.15/hr | Jun 26, 2025 | Old, standing pool |
| ASSOCIATE VICE PRESIDENT/CMU ONLINE | Central Michigan University | Mount Pleasant, MI | – | – | – | Dec 1, 2026 | All caps |
| Part-Time PM Pasta - Student Dining | Ashland University | Ashland, OH | – | – | – | Dec 11, 2026 | Student job, type only in title |

Placeholder counts: 2,400 jobs, 75 schools, 20 states.

## 9. Look and feel

**Direction:** calm, credible, a little warm. Clear type, generous spacing, restrained color. It has to sit beside 75 different school logos without clashing.

**Today:** plain and functional. System font, near-white background, one blue. All of it can change.

| Use | Current value |
|---|---|
| Text / secondary text | `#1c2430` / `#5b6676` |
| Lines / background | `#e3e7ec` / `#fafbfc` |
| Accent | `#1f5fbf` |

- **Name:** College & University Careers. No logo exists; a simple text wordmark is enough.
- **School logos:** small website icons, often 32px or less, in mixed shapes and quality. Show them at 28–48px on a neutral tile. Schools without one get an initials badge.
- **Avoid:** stock campus photos, mortarboards, gradients, big illustrations, and cards where a simple row would do.
- **Words:** plain and specific. "42 open jobs at Ashland University", not "Discover your next opportunity".

## 10. Accessibility and speed

- Meet WCAG 2.2 AA: contrast, visible keyboard focus, 44px touch targets on mobile
- Everything works by keyboard, including the filter sheet
- Never use color alone to carry meaning
- Announce result counts to screen readers when filters change
- At most one web font family; no required images beyond school logos
- Light theme only for now

## 11. What to deliver

1. The eight screens at both sizes, plus the search states in section 6
2. Components: header, footer, search box, job row (with and without school), job facts, apply button and sticky bar, filter group, filter sheet, chips, school item, state item, paging, school mark, empty message
3. Default, hover, focus and active states for anything clickable
4. Colors, type sizes, spacing and corner radius as named CSS variables
5. HTML and plain CSS where possible. The site has no React or Tailwind and doesn't need them.

**It's working if** a first-time visitor on a phone can go from Home to the apply button for a relevant job in under a minute, and the sparse jobs look as finished as the complete ones.
