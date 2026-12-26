# Changelog

All notable user-visible changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- Stream filters, sorting, search, URL-backed list state, pagination, and CSV export.
- Stream export and print layout.
- Freighter wallet watching and support for multiple wallet adapter implementations.
- Toast notifications, transaction progress tracking, live balance display, and a maximum-withdraw action.
- Storybook, Playwright, mock data mode, Lighthouse CI, and bundle-size reporting.
- Wallet account menus, network warnings, the app manifest, and loading/error states.

### Changed
- List views now refresh on tab focus and retry transient API failures.
- Stream creation now includes confirmation, URL prefill, duplicate-action protection, and draft persistence.
- API and contract data handling now validates API responses and surface RPC and contract errors clearly.

### Fixed
- Stream, filter, form, copy, navigation, timeline, and wallet controls now have improved accessibility.
- Improved focus states, labels, live regions, touch targets, reflow, and reduced-motion behavior.
- Corrected Futurenet passphrase handling and locale hydration differences.
- Improved CSV export filenames and coverage for cancelled and zero-decimal streams.

### Security
- Added basic security headers and tightened wallet and network error handling.
- Added a report-only Content Security Policy for browser-originated CSP reports; the policy is not enforced yet.
