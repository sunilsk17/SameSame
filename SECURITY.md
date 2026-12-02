# Security policy

SameSame handles people's bank statements, invoices and payroll files, so security reports get priority.

## What counts

- Anything that could send file contents, results or column names off the user's device: a network request, a weakness in the Content-Security-Policy, a way around it.
- A crafted file that makes a reader (CSV, .xlsx, .xls, .ods, HTML, XML) hang, crash the tab, run script or pollute prototypes.
- Script injection through file contents, recipe files or URL parameters.
- Anything in the command-line tool that reads or writes files the user did not name.

Wrong matches are bugs, not security issues: please open a normal issue for those.

## How to report

Please do not open a public issue. Use GitHub's private vulnerability reporting on this repository (**Security → Report a vulnerability**). Include the steps, the browser or Node version, and a minimal file that shows the problem, with made-up values.

You will get an answer within 7 days. Fixes are released as soon as they are ready, and reporters are credited in the changelog unless they ask not to be.

## Supported versions

Only the latest release and the `main` branch get security fixes.
