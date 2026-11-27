<p align="center">
  <img src="docs/assets/cheybuild-logo.jpg" alt="CheyBuild — Build with Victory" width="260" />
</p>

# CheyBuild

**Open-source Jenkins visual pipeline builder** — a beginner-friendly **Backend-as-a-Service (BaaS)** and **Drag-and-Drop Visual Pipeline Studio** powered by **Jenkins Core**. Users build CI/CD pipelines visually by dragging and connecting prebuilt blocks—no Groovy or `Jenkinsfile` coding required.

### Name Meaning
- **Chey (ជ័យ)** = Victory / Triumph
- **Build** = Building software and successful pipelines

**Repository:** `cheybuild`

---

## Architecture

- **`backend/` (BaaS API Server — Fastify + TypeScript + Node `node:sqlite`)**
  - **Prebuilt Block Catalog & Templates** (`/api/catalog/blocks`, `/api/catalog/templates`): Beginner-friendly blocks (Git Checkout, Install Dependencies, Lint, Run Tests, Security Scan, Docker Build, Approval Gate, Save Artifacts, Webhook Notify, Post Actions) with form schemas and starter templates.
  - **Visual Graph -> Declarative Jenkinsfile & `WorkflowJob` XML Compiler** (`/api/compile`, `/api/pipelines/:id/jenkinsfile`, `/api/pipelines/:id/config.xml`): Topological stage ordering, automatic `parallel {}` stage generation for branched nodes, cycle detection, and beginner-friendly diagnostics.
  - **Jenkinsfile Reverse Importer** (`/api/import/jenkinsfile`): Converts existing Declarative `Jenkinsfile`s back into visual drag-and-drop blocks.
  - **Jenkins Core Client** (`/api/jenkins/*`): Connects to any Jenkins Core controller via REST API + CSRF Crumb Issuer (`/crumbIssuer/api/json`), validates pipelines using Jenkins Core's `/pipeline-model-converter/validate`, provisions jobs via `/createItem` & `/job/:name/config.xml`, triggers builds, and streams `wfapi/describe` stages + `logText/progressiveText`.
  - **Dual Execution Engine & Live SSE Logs** (`/api/pipelines/:id/runs`, `/api/runs/:runId/stream`): Run pipelines directly on **Jenkins Core** or instantly in the built-in **Local Sandbox** without needing Jenkins running first.
  - **Interactive OpenAPI Docs**: Available at `http://localhost:4000/docs` (`/api/openapi.json`).

- **`frontend/` (CheyBuild Visual Studio — React + TypeScript + `@xyflow/react`)**
  - Uses `@xyflow/react` as the drag-and-drop node canvas with zoom, pan, minimap, auto-layout, and animated edge connections.
  - Zero-code dynamic forms for every block, 1-click starter templates, live `Jenkinsfile` & `config.xml` inspector, Jenkins Core connection settings modal, and a live streaming execution console.

- **`jenkins-core/` (Turnkey Jenkins Core Container)**
  - `jenkins/jenkins:lts-jdk21` preconfigured via **Jenkins Configuration as Code (`casc.yaml`)** and `plugins.txt` (`workflow-aggregator`, `pipeline-stage-view`, `pipeline-model-definition`, `git`, `ws-cleanup`, `timestamper`) with the setup wizard bypassed (`admin / admin123`).

---

## Quick Start

### Option 1: Local Development (Instant Sandbox + Optional Jenkins)

```bash
# 1. Install dependencies
npm run install:all

# 2. Start Backend BaaS (http://localhost:4000)
npm run dev:backend

# 3. Start CheyBuild Studio UI (http://localhost:5173)
npm run dev:frontend
```

Open **http://localhost:5173** in your browser. You can immediately drag blocks, load templates, preview the generated `Jenkinsfile`, and click **Run Pipeline** in **Local Sandbox** mode.

### Option 2: Full Stack with Real Jenkins Core (Docker Compose)

```bash
docker compose up --build
```

- **CheyBuild Studio UI**: http://localhost:5173
- **BaaS API & Docs**: http://localhost:4000/docs
- **Jenkins Core Controller**: http://localhost:8080 (`admin` / `admin123`)

---

## Testing & Verification

```bash
npm test
npm run typecheck
npm run build
```

---

## 🤝 Contributing

Contributions are currently **closed** while CheyBuild is in active early development ahead of its first public release.

---

## 📄 License

This project is open source. The license will be specified before the first public release.

---

## 🇰🇭 Made in Cambodia

**CheyBuild** — *Build with Victory.*

Created with ❤️ by Cambodian developers, for developers around the world.
