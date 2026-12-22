# ShiftDesk: how the system works

ShiftDesk records staff attendance for hotels and motels and turns it into payroll. Four kinds of people sign in, each with their own panel.
Employees punch themselves in and out on their own dashboard. Managers follow attendance, assign tasks and set shifts and departments, but can't punch anyone else in or out.

This document shows the system as simple flowcharts: who uses it, what each module does, and how the main tasks
flow from start to finish. The diagrams display on GitHub. To see them locally, open
[system-flow.html](system-flow.html) in a browser (it needs an internet connection to draw the diagrams).

---

## 1. Users

| User | Signs in? | In one sentence |
|---|---|---|
| **Super Admin** | Yes | Runs the ShiftDesk platform: creates owners, bills them, keeps the system healthy. Never sees staff records or attendance; payroll is view only. |
| **Owner** | Yes | Owns one or more hotels: follows their managers, sets the attendance rules, approves corrections to a manager's own times, runs the managers' payroll. |
| **Hotel Manager** | Yes | Runs one hotel day to day: follows attendance, assigns tasks, sets shifts and departments, decides leave, keeps staff records, runs the employees' payroll. |
| **Employee** | Yes, once their manager creates a sign-in | Works the shifts: punches in and out, takes breaks, completes tasks, follows their hours, applies for leave, uploads documents, checks their pay. |

Each level only sees the level directly below it (payroll is the exception: the owner and, view only, the Super Admin can see it too):

```mermaid
flowchart TD
    SA["Super Admin<br/>runs the platform"] -->|creates and bills| OW["Owner<br/>owns hotels"]
    OW -->|creates and follows| MG["Hotel Manager<br/>runs one hotel"]
    MG -->|creates the sign-in, approves leave,<br/>checks documents| EM["Employee<br/>sees only their own record"]
```

---

## 2. System overview

```mermaid
flowchart LR
    subgraph People
        SA[Super Admin]
        OW[Owner]
        MG[Hotel Manager]
        EM[Employee]
    end
    People -->|web browser| UI["ShiftDesk web app<br/>screens for each role"]
    UI -->|secure API calls| SV["ShiftDesk server<br/>checks role and hotel on every request"]
    SV --> DB[("Database<br/>hotels, people, attendance,<br/>leave, payroll, billing, audit log")]
    SV --> DOC[("Employee documents<br/>encrypted, private storage")]
    SV --> BK[("Automatic backups<br/>one a day kept for 30 days")]
    SV --> AL["Live alerts<br/>breaks, no-shows,<br/>missed punch-outs, overtime"]
    AL --> UI
    SV --> PP["Payment provider<br/>simulated for now"]
    PP -->|payment status| SV
```

---

## 3. Signing in

Everyone signs in with a username such as `olivia_manager_seasidegrandhotel@shiftdesk`.

```mermaid
flowchart TD
    A([Open ShiftDesk]) --> B[Enter username and password]
    B --> C{5 wrong tries<br/>in 15 minutes?}
    C -->|Yes| C1[Locked for 15 minutes] --> B
    C -->|No| D{Password right?}
    D -->|No| D1[Invalid username or password] --> B
    D -->|Yes| E{Hotel or owner<br/>account disabled?}
    E -->|Yes| E1[Sign-in refused] --> Z([End])
    E -->|No| F{2-step verification on?}
    F -->|Yes| G[Enter 6-digit code from the<br/>authenticator app, or a recovery code]
    G --> G1{Code right?}
    G1 -->|No, 5 times| B
    G1 -->|No| G
    G1 -->|Yes| H
    F -->|No| H{Password set by someone else?}
    H -->|Yes| H1[Must choose a new password<br/>before anything else works] --> I
    H -->|No| I{2-step required for<br/>this role but not set up?}
    I -->|Yes| I1[Set up the authenticator app first] --> J
    I -->|No| J([Open the panel for their role])
```

---

## 4. Modules: who can reach what

```mermaid
flowchart TB
    subgraph SAP["Super Admin panel"]
        direction TB
        SA1[Dashboard]
        SA2[Owners and their hotels]
        SA3[Subscriptions and billing]
        SA4[Reports and analytics]
        SA5[Announcements to owners]
        SA6[Audit log of owners]
        SA7[Roles and permissions, read-only]
        SA8[Platform settings and security policies]
        SA9[System health and backups]
        SA10[Payroll of every hotel, view only]
    end
    subgraph OWP["Owner panel"]
        direction TB
        OW1[Dashboard of all their hotels]
        OW2[My hotels]
        OW3[Managers: accounts, hours, attendance]
        OW4[All employees: names and roles, share between hotels]
        OW5[Manager attendance and correction requests]
        OW6[Reports and analytics]
        OW7[Announcements to managers]
        OW8[Audit log of their managers]
        OW9[Settings: attendance rules, breaks, permissions]
        OW10[Payroll: managers' pay, rates, pay rules]
    end
    subgraph MGP["Hotel Manager panel"]
        direction TB
        MG1[Dashboard with live alerts]
        MG2[Live attendance, view only]
        MG12[Tasks: assign and follow]
        MG3[Breaks]
        MG4[Shifts: weekly roster, split shifts]
        MG5[Leave]
        MG6[Departments and job titles]
        MG7[Staff records and profiles]
        MG8[Attendance logs and corrections]
        MG9[Reports]
        MG10[My attendance and my audit log]
        MG11[Announcements and hotel settings, read-only]
        MG13[Payroll: employees' rates, review, authorize]
        MG14[My pay]
    end
    subgraph EMP["Employee panel"]
        direction TB
        EM1[Dashboard: punch in, breaks, punch out]
        EM2[My attendance]
        EM7[My tasks]
        EM3[My shifts]
        EM4[My leave: apply and follow]
        EM5[My documents]
        EM6[Notifications]
        EM8[My salary and payslips]
    end
    ALL["Every role: My Profile, password,<br/>2-step verification, signed-in devices,<br/>notification bell, theme follows the device"]
    SAP --- ALL
    OWP --- ALL
    MGP --- ALL
    EMP --- ALL
```

---

## 5. A working day: attendance

The manager sets each employee's shift and the owner sets each manager's shift. Everyone is notified of their shift in ShiftDesk, and again whenever it changes.
Each employee records their own actions on their own dashboard, and the manager records only their own. The server's clock is used for every entry, so times can't be
typed in by hand.

```mermaid
flowchart TD
    A([Employee arrives]) --> B{On approved leave today?}
    B -->|Yes| B1[No punch-in expected,<br/>no absence alert]
    B -->|No| C{Already punched in and out<br/>for this shift?}
    C -->|Yes| C1[Refused: shift completed,<br/>next punch-in at the next shift]
    C -->|No| S{Inside their allotted shift?<br/>Opens 15 min before the start}
    S -->|No| S1[Punch-in is closed,<br/>the next shift is shown]
    S -->|Yes| D[The person taps Punch in]
    D --> G1{GPS: within the hotel's<br/>permitted radius?}
    G1 -->|No| G2[Refused, with the distance<br/>and noted in the audit log]
    G1 -->|Yes| E{Later than the grace period?}
    E -->|Yes| E1[Marked late, by how many minutes]
    E -->|No| F[On duty]
    E1 --> F
    F --> G{Break?}
    G -->|Yes| H[The break is recorded with its reason:<br/>Lunch, Tea/Coffee, Emergency, Medical, Personal, Other]
    H --> I{Break longer than allowed?}
    I -->|Yes| I1[Alert: break overdue]
    I -->|No| J[The person taps End break]
    I1 --> J
    J --> F
    G -->|No| K[The person taps Punch out]
    K --> K1{GPS: within the hotel's<br/>permitted radius?}
    K1 -->|No| K2[Refused: punch out at the hotel]
    K1 -->|Yes| L[Hours worked = time on duty minus unpaid breaks]
    L --> M([Shift complete])
    F -.->|still punched in long after the shift ends| N[Alert: missed punch-out]
    A -.->|not punched in after the shift starts| O[Alert: no-show]
    F -.->|close to or past the overtime limit| P[Alert: overtime]
```

Emergency and medical breaks are also listed for the manager to mark as reviewed.

**About the location check.** The device that punches in must be at the hotel: the person's own phone, or a computer at the hotel. Breaks need no
location. ShiftDesk stores only the distance in metres, not the position. The browser reports the position, so the check stops ordinary remote punch-ins but not
someone who deliberately fakes their GPS.

---

## 6. Fixing a wrong time (corrections)

```mermaid
flowchart TD
    A([A punch-in or punch-out time is wrong]) --> B{Whose entry is it?}
    B -->|A staff member's| C[Manager corrects it and gives a reason]
    C --> D[New time saved, original time kept,<br/>written to the audit log]
    B -->|The manager's own| E[Manager sends a correction request to the owner]
    E --> F{Owner decides}
    F -->|Approve| D
    F -->|Reject, with a reason| G[Time stays as it was,<br/>manager sees the reason]
```

---

## 7. Leave

```mermaid
flowchart TD
    A([Employee wants time off]) --> B[Annual, Sick, Casual, Emergency, Unpaid or Other]
    B --> C{Overlaps leave already<br/>approved or waiting?}
    C -->|Yes| C1[Refused]
    C -->|No| S{Who enters it?}
    S -->|Employee applies| F
    S -->|Manager records it| D{Approve now?}
    D -->|Yes| E[Approved]
    D -->|Later| F[Waiting for a decision] --> G{Manager decides}
    G -->|Approve| E
    G -->|Reject, with a reason| H[Rejected]
    E --> I[Shows on the weekly roster,<br/>no absence alerts on those days]
    E --> J[Can still be cancelled by the manager]
    E --> K[Employee gets a notification]
    H --> K
```

### Employee documents

```mermaid
flowchart TD
    A([Employee uploads a document]) --> B{PDF, JPEG or PNG,<br/>up to 3 MB?}
    B -->|No| B1[Refused]
    B -->|Yes| C[Encrypted and stored,<br/>manager gets an alert]
    C --> D{Manager checks it}
    D -->|Approve| E[Approved]
    D -->|Reject, with a reason| F[Employee is asked to upload it again] --> A
```

---

## 8. Payroll

The hotel manager runs the employees' payroll and the owner runs the managers'. **Payments are simulated and taxes are estimates** until a payroll provider is connected.

```mermaid
flowchart TD
    A([Pay period ends]) --> B["Calculated from attendance:<br/>hours, overtime, breaks, leave,<br/>allowances and deductions"]
    B --> C["Taxes worked out:<br/>federal, Social Security, Medicare,<br/>state, New York City"]
    C --> D{Everyone has<br/>an hourly rate?}
    D -->|No| D1[Manager sets the rate] --> B
    D -->|Yes| E[Each person is asked<br/>to check their pay]
    E --> F[Payroll Review Request,<br/>with a question or file if needed]
    F --> G{Manager reviews<br/>each statement}
    G -->|Return for correction| H[Fix attendance, rate or item,<br/>then recalculate]
    H -->|figures changed| E
    G -->|Approve| I{Everyone without an<br/>open question approved?}
    I -->|No| G
    I -->|Yes| J["Authorize Payroll<br/>with the password"]
    J --> K[Payroll locked, payments submitted<br/>for pay day]
    K --> L{Payment arrived?}
    L -->|Yes| M[Salary slip ready, person notified,<br/>references kept in the history]
    L -->|Failed or returned| N[Payer checks the bank account<br/>and selects Pay the rest] --> K
```

- Review requests close the day before pay day, unless the payroll was ready too late for that.
- Someone without a checked bank account is not paid with the others. Their payment is submitted once the account is ready.
- The hotel's owner approves each employee's new or changed bank account before pay goes to it, authorizes payments outside payroll, and authorizes a payroll with pay above the hotel's limit per person.
- How often people are paid is set per hotel. A schedule less frequent than the hotel's state allows shows a warning.

---

## 9. Owners, hotels and billing (Super Admin)

```mermaid
flowchart TD
    A([New hotel group signs up]) --> B[Super Admin creates the owner<br/>and ticks the hotels they own]
    B --> C[Owner gets a temporary password,<br/>must change it at first sign-in]
    B --> D[Subscription: price per hotel per month]
    D --> E[Each month: generate invoices]
    E --> F{Paid?}
    F -->|Yes| G[Record the payment:<br/>date, method, reference]
    F -->|Not by the due date| H[Shown as overdue,<br/>alert on the dashboard]
    C --> I[Owner creates a manager for each hotel]
    I --> J[Manager adds staff, sets shifts<br/>and starts recording attendance]
```

ShiftDesk keeps the billing records; it does not charge cards.

---

## 10. Use cases by user

### Super Admin
| Use case | Where |
|---|---|
| Create, edit and disable owners; give them hotels | Owners |
| Register a hotel, activate or deactivate it | Owners → owner page |
| Set plan prices, change an owner's subscription | Subscriptions & Billing |
| Generate monthly invoices, record payments, void unpaid invoices | Subscriptions & Billing |
| Send announcements to all or chosen owners | Notifications & Announcements |
| See what owners did | Audit Logs |
| Reset an owner's password or 2-step verification | Owners → owner page |
| Set security policies: require 2-step, session length | Platform Settings |
| Check system health, make and download backups | System Health & Backups |
| See every hotel's payroll, open questions and failed payments, without changing them | Payroll |

### Owner
| Use case | Where |
|---|---|
| See today's attendance, lateness and hours across all hotels | Dashboard |
| Open one hotel: its manager, figures, departments, employees | My Hotels |
| Create managers, edit them, reset their password or 2-step | Managers |
| Follow a manager's hours and attendance history | Managers, Manager attendance |
| Approve or reject a manager's request to correct their own time | Manager attendance |
| Let an employee also work at another of their hotels | All Employees → Share |
| Set a manager's shift and notify them of it | Managers → calendar and bell buttons |
| Set each hotel's location and permitted distance | My Hotels → Edit hotel |
| Choose how early punch-in opens, and whether the location is checked | Settings |
| Set attendance rules, break allowances, paid breaks and manager permissions | Settings |
| Send announcements to their managers | Notifications & Announcements |
| Compare hotels: hours, punctuality, workforce | Reports & Analytics |
| Set managers' rates, review and authorize their payroll | Payroll |
| Choose how often managers are paid and their pay day | Payroll → Pay rules |
| Report on authorized payroll across hotels | Payroll → Reports |

### Hotel Manager
| Use case | Where |
|---|---|
| See who is working, on break or off | Live attendance |
| Assign tasks and see when they are done | Tasks |
| Act on live alerts: overdue breaks, no-shows, missed punch-outs, overtime | Dashboard, bell |
| Review emergency and medical breaks | Breaks |
| Set shift times, working days and department, including split shifts | Shifts |
| Notify the team, or one person, of their shift | Shifts → Notify team |
| Punch themselves in and out, at the hotel and during their own shift | Live attendance, My attendance |
| Record leave, approve or reject it, cancel it | Leave |
| Create departments and job titles | Departments |
| Add and edit staff, photo, employment status | Staff |
| Correct a staff member's entry with a reason | Attendance logs |
| Ask the owner to correct their own entry | My attendance |
| Run and export reports: CSV, Excel, PDF | Reports |
| Create an employee's sign-in, reset their password or 2-step, turn access off | Staff → the person |
| Check an employee's documents | Staff → the person |
| Keep their contact number up to date | My Profile |
| Set hourly rates, allowances and deductions | Payroll → People & rates |
| Check, correct, approve and authorize the employees' payroll | Payroll → Pay runs |
| Follow payments and send failed ones again | Payroll → Payments, Pay runs |
| Report on authorized payroll by pay period and person | Payroll → Reports |
| Set the employees' pay schedule, overtime, paid breaks and leave | Payroll → Pay rules |
| See their own pay | My pay |

### Employee
| Use case | Where |
|---|---|
| Punch in and out, start and end a break | Dashboard |
| Follow their hours, lateness and past shifts, and export them | My attendance |
| Complete tasks from the manager | My tasks, Dashboard |
| See their schedule | My shifts |
| Apply for leave, see the decision, cancel an application | My leave |
| Upload required documents | My documents |
| Check their pay, send a review request or question, download salary slips | My salary & payslips |
| Enter their bank account and Form W-4 tax details | My salary & payslips |
| Read decisions and reminders | Notifications, bell |
| Photo, contact details, emergency contact, password, 2-step | My Profile |

---

## 11. Rules the system enforces

| Rule | What happens |
|---|---|
| One punch-in per shift | After punching in and out, no new punch-in until the next scheduled shift. Overnight shifts count as the day they started. |
| Everyone punches in for themselves | A manager can't punch an employee in or out. If a recorded time is wrong, the manager corrects it with a reason. |
| Punch-in only during the allotted shift | It opens 15 minutes before the start (the owner can change this) and closes when the shift ends. It stays closed on days off and approved leave. A late punch-out is always possible. |
| Punch-in and punch-out only at the hotel | The device's location must be within the hotel's permitted radius (200 m unless the owner changes it). A hotel without a location can't record either until the owner sets it. |
| Shifts are set one level up | The manager sets the employees' shifts; the owner sets the managers'. Each change notifies the person. |
| Server clock only | Punch-in and punch-out times come from the server, never from a typed time. |
| Corrections keep a trail | Every changed time keeps the original and needs a reason. |
| Managers can't correct their own times | They send a request; the owner decides. |
| Each role sees only its own level | Super Admin: owners. Owner: their own hotels and managers. Manager: their own hotel. Employee: their own record. |
| Employees can't change times | Only a manager can correct an entry, with a reason. The employee is told. |
| The owner decides what employees may do | Self punch-in, leave applications and attendance history can each be switched off under Settings. |
| Pay is private | Only the person, their hotel's manager (employees only), the owner and the Super Admin (view only) can see it. |
| Nobody runs their own payroll | The manager pays the employees; the owner pays the managers. |
| No payment without a full review | Authorize Payroll needs every statement approved and the payer's password. Someone with an open question is held back and paid after the answer; the others don't wait. |
| No rate, no bulk approval | People who worked without an hourly rate have to be reviewed one by one. |
| An authorized payroll is locked | It can't be recalculated, and its salary slips never change. Rates can't be changed for days it covers. |
| Test payments only | Payments are simulated and taxes are estimates until a payroll provider is connected. |
| Sign-in lock | 5 wrong passwords or codes lock that sign-in for 15 minutes. Wrong current passwords when changing a password are limited the same way. |
| Temporary passwords | Must be changed before anything else works. |
| Real dates only | Dates such as 31 February are refused. |
| Everything is logged | Every change goes to the audit log. |
