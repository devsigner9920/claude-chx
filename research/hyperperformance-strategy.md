# chx Hyperperformance Strategy — 논문 기반

23편의 2024-2026 논문에서 추출한 최적화 전략을 chx 아키텍처에 매핑.
우선순위는 **impact × feasibility** 기준.

---

## 연구 소스 요약

| 영역 | 논문 수 | 핵심 출처 |
|---|---|---|
| 비용/지연 최적화 | 7 | LLMCompiler, BAMAS, RouteLLM, PASTE, AgentDiet, Ares, AdaptOrch |
| 품질/분해 전략 | 8 | DSPy, PairCoder, CODESIM, CWM, Spec Kit Agents, CodeCoR, AlphaCodium, VeriMAP |
| 실패 모드/벤치마크 | 8 | SWE-agent, MapCoder, CodeR, AgentCoder, MAST Taxonomy, UTBoost, Coin Flip |

---

## Tier 1: 즉시 적용 가능 (v0.3 scope)

### 1. Adaptive Reasoning Effort — 서브태스크별 모델/노력 라우팅

**근거**: Ares (2026) — 고정 high-effort 대비 reasoning token **52.7% 감소**, 성능 동일.
RouteLLM (ICLR 2025) — 쿼리별 강/약 모델 라우팅으로 **2x+ 비용 절감**.

**chx 적용**:
- orchestrator가 각 서브태스크의 복잡도를 판단 (decomposition axis 기반)
- 단순 태스크 (파일 읽기, grep, 단일 함수 작성) → `--model sonnet` + `--effort medium`
- 복잡 태스크 (아키텍처 분해, cross-package 구현) → `--model opus` + `--effort high`
- verifier는 항상 `--effort high` (검증 정확도가 전체 품질을 좌우)

**구현**: `claudeCli.mjs`의 `kickoffArgs`에 `--model` / `--effort` 파라미터 추가.
orchestrator.md에 복잡도 판단 + 모델 선택 가이드 추가.

**예상 효과**: 비용 30-50% 감소, 지연 20-40% 감소.

---

### 2. DAG 기반 병렬 디스패치

**근거**: LLMCompiler (ICML 2024) — ReAct 대비 **3.7x latency 감소, 6.7x 비용 절감**.
AdaptOrch (2026) — topology가 모델 선택보다 중요. 12-23% 개선.

**chx 적용**:
- brief의 `decomposition[].coupled_with` 링크로 dependency graph 구축
- 독립 노드는 **동시 dispatch** (Task tool 여러 개 동시 호출)
- 의존 노드는 **순차 실행**
- orchestrator.md에 "가능한 한 병렬화하되, coupled 노드만 순차" 원칙 이미 있음 → 더 공격적으로 적용

**구현**: orchestrator.md의 DISPATCH 단계에서 "최대 3개 서브에이전트 동시 파견 가능" 명시.
brief-architect가 decomposition에 dependency edge를 명확히 기록.

**예상 효과**: 전체 latency 2-3x 감소 (특히 research 단계).

---

### 3. Trajectory Compression — 컨텍스트 다이어트

**근거**: AgentDiet (FSE 2026) — 불필요 정보 reflection 기반 제거. Input token **40-60% 감소**, 비용 **21-36% 절감**.

**chx 적용**:
- orchestrator가 서브에이전트에 넘기는 프롬프트에서 "이전 서브태스크 전체 결과"가 아닌 **핵심 findings만 요약**
- session-summary.md를 서브에이전트 프롬프트의 컨텍스트로 사용 (전체 graph 대신)
- verifier에게는 success_criteria + artifact paths만 전달 (world_model 전체 불필요)

**구현**: orchestrator.md의 GENERATE PROMPT 단계에 "compactness rule" 추가.

**예상 효과**: 토큰 20-40% 감소.

---

### 4. 테스트-코드 분리 생성 (Independent Verification)

**근거**: AgentCoder (2024) — 테스트와 코드를 **별도 에이전트**가 생성.
Pass@1: HumanEval **96.3%**, MBPP **91.8%**. 단일 에이전트 대비 25%+ 향상.
MAST (2025) — "잘못된 검증"이 전체 실패의 **9.1%** 차지.

**chx 적용**:
- implementer가 코드를 만들 때 테스트도 함께 만들지 **않도록** 지시
- verifier가 **독립적으로** 테스트를 작성하고 실행
- implementer의 코드와 verifier의 테스트가 서로를 보지 못한 상태에서 생성 → 편향 제거

**구현**: verifier.md에 "implementer가 만든 테스트를 그대로 쓰지 말고, success_criteria에서 직접 테스트를 유도하라" 추가.

**예상 효과**: 검증 신뢰도 대폭 향상 (잘못된 검증 9.1% → <2% 목표).

---

### 5. Step Repetition / Termination 방지

**근거**: MAST (2025, UC Berkeley) — 1,600+ 실행 트레이스 분석.
가장 빈번한 3대 실패:
- Step repetition **15.7%**
- Reasoning-action mismatch **13.2%**
- Termination 미인식 **12.4%**

**chx 적용**:
- orchestrator에 **반복 감지 규칙** 추가: "같은 서브에이전트에 동일/유사 프롬프트를 2회 이상 보내지 말 것. 2회째 실패하면 대안 전략으로 전환"
- **명시적 termination condition** (이미 v0.2에서 구현) + "모든 success_criteria PASS 외에는 종료하지 말 것" 강화
- **reasoning-action 일관성 검사**: 서브에이전트 반환 시 "내가 시킨 것 vs 실제로 한 것" 대조 (anti-drift check 확장)

**구현**: orchestrator.md에 3가지 anti-pattern 규칙 추가.

**예상 효과**: 전체 실패율 15-25% 감소 (MAST 기준 상위 3개 실패 모드 직접 공략).

---

## Tier 2: 중기 (v0.4 scope)

### 6. Simulation-Driven Plan Verification

**근거**: CODESIM (NAACL 2025) — 코드 생성 **전에** plan을 simulation으로 검증.
HumanEval 95.1%, MBPP 90.7%.

**chx 적용**:
- brief-architect가 생성한 decomposition을 orchestrator가 실행하기 전에, "이 plan대로 실행하면 success_criteria가 충족되는가?"를 **dry-run 추론**으로 검증
- plan에 논리적 gap이 있으면 실행 전에 수정

**구현**: orchestrator 루프의 INFER NEXT 단계에 "plan simulation" 서브스텝 추가.
또는 새로운 `plan-verifier` 에이전트 도입.

---

### 7. Context-Grounding Hooks (Phase-Level)

**근거**: Spec Kit Agents (2026) — 각 단계 사이에 read-only probing hook + validation hook 삽입.
Test 호환성 **99.7-100%** 유지, LLM-as-judge 점수 **+0.15**.

**chx 적용**:
- brief 생성 후 → "brief가 repo 현실과 부합하는가?" grounding check
- 각 implementer 반환 후 → "변경된 파일이 기존 코드와 호환되는가?" quick lint/build check
- verifier 전에 → "테스트 대상 파일이 실제로 존재하는가?" existence check

**구현**: hook 스크립트 또는 orchestrator 루프 내 validation 서브스텝으로 구현.

---

### 8. Retrieval-Augmented Decomposition

**근거**: CodeR (2024) — 유사 이슈/패치를 컨텍스트로 활용. SWE-bench Lite **28.33%** (당시 SOTA).
MapCoder (ACL 2024) — retrieval agent가 유사 문제 코드를 제공.

**chx 적용**:
- researcher 에이전트가 "이전에 비슷한 태스크를 어떻게 풀었는가?" 를 repo git history + `.claude-harness/state/` 과거 아티팩트에서 검색
- implementer에게 유사 코드 패턴을 few-shot 예시로 제공

**구현**: researcher.md에 "repo history retrieval" 소스 추가.

---

### 9. Flow Engineering (Test-First Loop)

**근거**: AlphaCodium (2024) — 테스트 먼저 생성 → 코드 생성 → 테스트 실행 → 실패 기반 수정 반복.
GPT-4 정확도 **2.3x 향상** (CodeContests).

**chx 적용**:
- implementer에게 "코드 작성 전에 먼저 테스트를 작성하라" (TDD 패턴)
- 테스트 통과 시까지 반복
- verifier는 최종 독립 검증만 담당 (구현 단계의 테스트와 별도)

---

## Tier 3: 장기 (v1.0+)

### 10. DSPy 기반 프롬프트 자동 최적화

**근거**: DSPy (ICLR 2024) — 25-65% 성능 향상.
**경고**: Coin Flip (2026) — 72회 중 49%가 zero-shot 이하. 진단 필수.

**적용**: 각 에이전트 프롬프트를 DSPy 모듈로 정의, 벤치마크 결과로 end-to-end 컴파일.
단, $80 ANOVA pre-test로 효과 있는 컴포넌트만 선택적 최적화.

### 11. Multi-Agent Verification Ensemble

**근거**: CodeX-Verify (2025) — 4개 검증 에이전트 앙상블. 단일 대비 **+39.7pp** 정확도.

**적용**: verifier를 단일 에이전트 대신 {static-analysis, test-execution, property-check, LLM-review} 앙상블로 확장.

### 12. Pre-Defined Task Graph Templates

**근거**: CodeR (2024) — "실행 중 계획보다 사전 계획이 더 효과적". 사전 정의 Plan A-D.

**적용**: 자주 반복되는 태스크 패턴 (REST API, 모노레포, CLI tool 등) 별로
pre-built decomposition template을 `.claude-harness/templates/` 에 저장하고 brief-architect가 매칭.

---

## 비용-효과 예측 매트릭스

| 전략 | 비용 절감 | 품질 향상 | 지연 감소 | 구현 난이도 |
|---|---|---|---|---|
| 1. Adaptive effort | **30-50%** | 0% | **20-40%** | 낮음 |
| 2. DAG 병렬 | 0% | 0% | **50-70%** | 중간 |
| 3. Trajectory compression | **20-40%** | 0% | 10% | 낮음 |
| 4. 테스트-코드 분리 | 10% 증가 | **+25%** | 0% | 낮음 |
| 5. MAST anti-patterns | **15%** (실패 감소) | **+15-25%** | 10% | 낮음 |
| 6. Plan simulation | 5% 증가 | **+10-15%** | -5% | 중간 |
| 7. Grounding hooks | 5% 증가 | **+5-10%** | -5% | 중간 |
| 8. Retrieval augmentation | 0% | **+10%** | -10% | 높음 |
| 9. TDD flow | 10% 증가 | **+15-20%** | -10% | 중간 |

---

## 즉시 적용 로드맵 (v0.3)

```
Week 1: Strategy 1 (adaptive effort) + 3 (trajectory compression) + 5 (MAST anti-patterns)
         → 프롬프트 수정만으로 가능. 코드 변경 최소.
         → 예상: 비용 40% 감소, 실패율 20% 감소

Week 2: Strategy 4 (테스트-코드 분리) + 2 (DAG 병렬)
         → verifier.md 수정 + orchestrator.md 병렬 가이드
         → 예상: 품질 25% 향상, latency 50% 감소

Week 3: 벤치마크 재실행 (easy/medium/hard) + 비교
         → v0.2 vs v0.3 delta 측정
```

---

## References (23편)

### Orchestration Optimization
1. LLMCompiler — Kim et al., ICML 2024
2. BAMAS — Setlur et al., AAAI 2026
3. RouteLLM — Ong et al., ICLR 2025
4. PASTE — Speculative tool execution, 2026
5. AgentDiet — Trajectory reduction, FSE 2026
6. CodeCoR — 4-agent self-reflection, 2025
7. Evolving Orchestration — RL-trained orchestrator, 2025
8. CodeX-Verify — Verification ensemble, 2025

### Prompt & Decomposition
9. DSPy — Khattab et al., ICLR 2024
10. Coin Flip — Zhang et al., 2026
11. PairCoder — NJU, ASE 2024 (Distinguished Paper)
12. CODESIM — NAACL 2025 Findings
13. CWM — Meta AI, 2026
14. Spec Kit Agents — Taghavi & Bhavani, 2026
15. Ares — Yang et al., 2026
16. AdaptOrch — Yu, 2026

### Benchmarks & Failure Modes
17. SWE-agent — Yang et al., NeurIPS 2024
18. MapCoder — Islam et al., ACL 2024
19. CodeR — Chen et al., 2024
20. AgentCoder — Huang et al., 2024
21. AlphaCodium — Ridnik et al., 2024
22. MAST Taxonomy — Cemri et al., UC Berkeley, 2025
23. UTBoost — Yu et al., ACL 2025
