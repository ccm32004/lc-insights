# Phase 1A — LeetCode API Discovery

## Objective

Investigate the capabilities, response structures and limitations of `leetcode-query` before designing the submission ingestion pipeline and database schema.

## Discovery Requirements

### 1. Package Investigation

- Inspect the installed package version, documentation, source code and TypeScript definitions.
- Identify relevant public methods and their parameters.
- Verify whether the package is maintained and relies on unofficial LeetCode endpoints.

### 2. Authentication

- Determine the supported authentication mechanism.
- Verify authenticated access to personal submission history.
- Determine session expiration behaviour and authentication requirements.
- Ensure credentials are excluded from Git and diagnostic output.

### 3. Submission History

Retrieve a small sample of recent submissions and investigate:

- Unique submission identifiers
- Problem identifiers
- Submission timestamps and their format
- Submission status
- Programming language
- Runtime and memory usage
- Availability of unsuccessful submissions
- Historical retrieval limits

### 4. Submission Details

Determine whether individual submission details provide:

- Submitted source code
- Error messages
- Failed test cases
- Expected and actual outputs
- Additional execution statistics

Identify which fields are consistently available and which depend on submission status.

### 5. Problem Metadata

Investigate access to:

- Internal question ID
- Frontend problem number
- Title and title slug
- Difficulty
- Topic tags
- Problem description and constraints

Determine which identifier should be used to associate submissions with problems.

### 6. Pagination and Reliability

Investigate:

- Pagination parameters and response structure
- Maximum page size
- Submission ordering
- Pagination termination conditions
- Rate limits and error responses
- Potential historical data restrictions

Do not intentionally trigger rate limits.

## Deliverables

Create `docs/API_DISCOVERY.md` documenting:

- Verified API methods and parameters
- Sanitized example responses
- Field names, types and nullability
- Relationships between submissions and problems
- Confirmed capabilities and limitations
- Unverified assumptions
- Recommendations for the ingestion pipeline

Create minimal experimental scripts under `scripts/discovery/` to reproduce verified findings.

## Acceptance Criteria

- Authenticated access is verified.
- Recent submission history is successfully retrieved.
- Submission details and problem metadata are inspected.
- Pagination behaviour is tested using small samples.
- Findings distinguish verified behaviour from assumptions.
- No authentication credentials are exposed.

## Out of Scope

- Full historical backfill
- Production ingestion pipeline
- Database implementation
- Chrome extension
- Analytics
- AI integration

## Implementation Constraints

- Keep discovery scripts minimal.
- Avoid unnecessary abstractions and dependencies.
- Do not design the final database schema yet.
- Do not assume undocumented functionality works.
- Document blockers rather than implementing speculative workarounds.

