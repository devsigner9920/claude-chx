# LLM 기반 Multi-Agent 코드 생성 시스템 최적화 연구 조사

> 조사일: 2026-04-12
> 범위: 2024-2026년 학술 논문 및 기술 보고서
> 초점: CLI 오케스트레이션 하네스 (brief-architect -> orchestrator -> subagents -> verifier) 파이프라인에 적용 가능한 기법

---

## 1. Latency/Cost 최적화

### 1.1 LLMCompiler: An LLM Compiler for Parallel Function Calling

- **저자:** Sehoon Kim, Suhong Moon, Ryan Tabrizi, Nicholas Lee, Michael W. Mahoney, Kurt Keutzer, Amir Gholami (UC Berkeley)
- **연도/발표:** 2024, ICML 2024
- **arXiv:** [2312.04511](https://arxiv.org/abs/2312.04511)
- **핵심 기법:** 컴파일러 이론에서 영감을 받아 LLM의 function calling을 스케줄링 문제로 모델링. (1) Function Calling Planner가 실행 계획을 수립하고, (2) Task Fetching Unit이 의존성 그래프(DAG)에 따라 병렬 가능한 작업을 디스패치하며, (3) Executor가 병렬 실행. 계획(planning)과 실행(execution)을 분리하는 것이 핵심 추상화.
- **측정된 개선:**
  - ReAct 대비 최대 **3.7x latency 감소**
  - 최대 **6.7x 비용 절감**
  - 최대 **~9% 정확도 향상**
- **하네스 적용 가능성:** Orchestrator가 subagent 작업을 DAG으로 모델링하여 독립적인 subagent들을 병렬 실행할 수 있음. 예를 들어, 서로 다른 파일을 수정하는 subagent들은 동시 실행 가능. Brief-architect 단계에서 의존성 그래프를 명시적으로 출력하도록 하면 orchestrator가 이를 활용하여 최적 스케줄링 가능.

---

### 1.2 BAMAS: Structuring Budget-Aware Multi-Agent Systems

- **저자:** Liming Yang, Junyu Luo, Xuanzhe Liu, Yiling Lou, Zhenpeng Chen (Peking University, UIUC, NTU)
- **연도/발표:** 2025, AAAI 2026 (oral paper)
- **arXiv:** [2511.21572](https://arxiv.org/abs/2511.21572)
- **핵심 기법:** 예산 제약 하에서 multi-agent 시스템을 구조화하는 3단계 접근법: (1) Integer Linear Programming으로 최적 LLM 풀 선택 (성능/비용 균형), (2) 오프라인 강화학습으로 agent 간 협업 topology 결정 (chain, debate, planner-driven 등), (3) 선택된 LLM 풀과 topology로 시스템 인스턴스화.
- **측정된 개선:**
  - 동등한 성능을 유지하면서 **최대 86% 비용 절감**
  - 3개 대표 태스크 도메인에서 평가
- **하네스 적용 가능성:** 하네스의 각 단계(architect, orchestrator, subagent, verifier)에 서로 다른 모델을 할당하는 라우팅 전략에 직접 적용 가능. 예: architect/verifier에는 강력한 모델, subagent에는 비용 효율적 모델 사용. 태스크 복잡도에 따라 topology를 동적으로 전환 (간단한 작업은 단일 agent, 복잡한 작업은 multi-agent debate).

---

### 1.3 RouteLLM: Learning to Route LLMs with Preference Data

- **저자:** Isaac Ong, Amjad Almahairi, Vincent Wu, Wei-Lin Chiang, Tianhao Wu, Joseph E. Gonzalez, M Waleed Kadous, Ion Stoica (UC Berkeley / Anyscale)
- **연도/발표:** 2024, ICLR 2025
- **arXiv:** [2406.18665](https://arxiv.org/abs/2406.18665)
- **핵심 기법:** Human preference data를 활용하여 쿼리별로 강한 모델과 약한 모델 사이를 동적으로 라우팅하는 경량 라우터 학습. Chatbot Arena의 preference 데이터로 학습하며, data augmentation으로 성능 강화. 쿼리 특성을 추론하여 단일 모델만 호출함으로써 비용과 latency 동시 최적화.
- **측정된 개선:**
  - GPT-4 대비 **2x 이상 비용 절감** (동등 품질 유지)
  - MT Bench: GPT-4 품질의 95% 유지하면서 CPT 3.66x 절감
  - MMLU: GPT-4 품질의 92% 유지하면서 CPT 1.41x 절감
  - 학습에 포함되지 않은 LLM 간 라우팅에서도 강건한 일반화
- **하네스 적용 가능성:** Subagent 호출 시 태스크 난이도에 따라 모델을 라우팅. 단순 코드 수정은 작은 모델(예: Haiku), 복잡한 아키텍처 설계는 큰 모델(예: Opus)로 자동 라우팅. 이를 통해 전체 파이프라인 비용을 크게 줄일 수 있음.

---

### 1.4 PASTE: Pattern-Aware Speculative Tool Execution

- **저자:** Yifan Sui, Han Zhao, Rui Ma, Zhiyuan He, Hao Wang, Jianxun Li, Yuqing Yang
- **연도:** 2026
- **arXiv:** [2603.18897](https://arxiv.org/abs/2603.18897)
- **핵심 기법:** Agent의 반복적인 "LLM 추론 -> 도구 실행" 직렬 루프에서 발생하는 병목을 해결. Agent 로그에서 반복되는 tool-call 패턴(Pattern Tuple)을 학습하고, 다음 tool call을 투기적(speculative)으로 미리 실행. 실제 호출이 예측과 일치하면 결과를 즉시 재사용하고, 불일치하면 폐기. Risk-aware 스케줄러가 유휴 리소스를 활용하여 latency를 감춤.
- **측정된 개선:**
  - **48.5% 평균 태스크 완료 시간 감소**
  - Tool execution throughput **1.8x 향상**
  - 48% tool execution latency 감소 (추가 CPU 코어 1-3개, 메모리 250MB)
  - 1초 latency 감소당 CPU 0.02 core-seconds, 메모리 2.6MB, 네트워크 0.9MB 소비
- **하네스 적용 가능성:** Subagent가 파일 읽기, grep, 테스트 실행 등 도구를 반복 호출하는 패턴이 예측 가능하므로, 다음 도구 호출을 미리 실행하여 latency를 감춤. 예: 코드 수정 후 테스트 실행이 거의 항상 뒤따르므로 코드 수정 중에 테스트 환경을 미리 준비.

---

### 1.5 AgentDiet: Reducing Cost of LLM Agents with Trajectory Reduction

- **저자:** Yuan-An Xiao, Pengfei Gao, Chao Peng, Yingfei Xiong (Peking University)
- **연도/발표:** 2025, FSE 2026
- **arXiv:** [2509.23586](https://arxiv.org/abs/2509.23586)
- **핵심 기법:** Coding agent의 trajectory에 포함된 쓸모없는(useless), 중복된(redundant), 만료된(expired) 정보를 reflection 모듈로 식별 및 제거하는 inference-time 접근법. 평균 48.4K 토큰의 agent trajectory에서 반복 처리로 인해 태스크당 100만 토큰 이상이 누적되는 비효율을 해소.
- **측정된 개선:**
  - Input token **39.9%~59.7% 감소**
  - 최종 computational cost **21.1%~35.9% 절감**
  - Agent 성능 유지 (-1.0%~+2.0%, 성능 저하 없음)
  - Claude 4 Sonnet, Gemini 2.5 Pro / SWE-bench Verified, Multi-SWE-bench Flash에서 평가
- **하네스 적용 가능성:** Multi-turn subagent 세션에서 trajectory가 길어질수록 비용이 기하급수적으로 증가. AgentDiet의 reflection 모듈을 subagent wrapper에 통합하여, 각 턴마다 이전 trajectory에서 불필요한 정보를 자동 제거. 특히 여러 파일을 순회하며 수정하는 장기 실행 subagent에 효과적.

---

## 2. 품질 향상 (Task Decomposition, Reflection, Self-Critique)

### 2.1 CodeCoR: An LLM-Based Self-Reflective Multi-Agent Framework for Code Generation

- **저자:** Ruwei Pan, Hongyu Zhang, Chao Liu
- **연도:** 2025
- **arXiv:** [2501.07811](https://arxiv.org/abs/2501.07811)
- **핵심 기법:** 4개 전문화된 agent (prompt 분석, 코드 합성, 테스트 케이스 생성, repair 조언)가 self-reflection 루프를 통해 협업. 각 agent가 여러 후보 출력을 생성하고 낮은 품질의 결과를 pruning. 테스트 실행과 repair 피드백 루프를 통해 반복적으로 개선. 핵심 혁신은 각 단계 사이에 reflection agent를 배치하여 중간 산출물의 점수를 매기고 문제를 위치시키는 것.
- **측정된 개선:**
  - GPT-3.5 Turbo 기반 **평균 Pass@1: 77.8%** (HumanEval/MBPP 변형)
  - GPT-4 기반 CodeSIM(유사 접근)은 HumanEval **94.5%**, MBPP **89.7%** 달성
  - CodeCoT, MapCoder 등 기존 baseline을 유의미하게 초과
- **하네스 적용 가능성:** Subagent의 코드 생성 결과를 별도의 "test-generation agent"와 "repair-advice agent"가 검증하는 파이프라인 구조에 직접 대응. Verifier가 단순 pass/fail 대신 구조화된 repair 힌트를 생성하고, subagent가 이를 활용하여 반복 수정하는 루프를 구성할 수 있음.

---

### 2.2 Multi-Agent Collaboration via Evolving Orchestration

- **저자:** (OpenReview 게재, 구체 저자 비공개)
- **연도:** 2025
- **출처:** [OpenReview](https://openreview.net/forum?id=L0xZPXT3le)
- **핵심 기법:** "Puppeteer-style" 패러다임 — 중앙 orchestrator("puppeteer")가 강화학습을 통해 훈련되어, 진행 중인 태스크 상태에 따라 agent("puppet")들의 순서와 우선순위를 동적으로 결정. 정적 조직 구조의 한계를 극복하여 태스크 복잡도와 agent 수가 증가해도 적응적으로 조정.
- **측정된 개선:**
  - Closed/open-domain 시나리오에서 **정적 구조 대비 우수한 성능**
  - **Computational cost 감소**
  - 핵심 개선이 "더 컴팩트하고 순환적인 추론 구조"의 출현에서 비롯됨을 분석
- **하네스 적용 가능성:** Orchestrator가 RL로 학습된 정책에 따라 subagent 호출 순서를 동적으로 조정. 태스크 진행 상황에 따라 일부 subagent를 건너뛰거나 추가 agent를 투입하는 적응적 전략. 예: 초기 subagent 결과가 충분히 좋으면 추가 review agent를 생략.

---

## 3. 검증 루프 (Verification)

### 3.1 CodeX-Verify: Multi-Agent Code Verification via Information Theory

- **저자:** Shreshth Rajan (Harvard University / Noumenon Labs)
- **연도:** 2025
- **arXiv:** [2511.16708](https://arxiv.org/abs/2511.16708)
- **핵심 기법:** 4개 전문화된 검증 agent (Correctness, Performance, Security, Style)가 각기 다른 종류의 버그를 탐지. 정보 이론의 mutual information submodularity를 수학적으로 증명하여, 조건부 독립인 다양한 탐지 패턴을 가진 agent들을 결합하면 단일 agent보다 더 많은 버그를 발견함을 보임. Agent 간 상관관계 rho=0.05~0.25로 실제 다른 버그를 탐지하는 것을 확인.
- **측정된 개선:**
  - 4-agent 결합 정확도: **76.1%** (99개 검증 샘플)
  - 단일 agent 대비 **+39.7 pp 향상** (32.8% -> 72.4%)
  - 최적 2-agent 조합 (Correctness + Performance): **79.3%**
  - 샘플당 200ms 미만 처리
  - Meta Prompt Testing(75%)과 동등하면서 테스트 실행 불필요
  - SWE-bench "해결" 패치의 29.6%가 실패한다는 점에서 검증의 중요성 입증
- **하네스 적용 가능성:** Verifier 단계를 단일 LLM 판정 대신 다중 전문 agent로 분해. 각 agent가 correctness, performance, security 측면을 독립적으로 평가하고 결과를 앙상블. 비용이 부담되면 가장 효과적인 2-agent 조합(Correctness + Performance)만 사용. 200ms 미만의 처리 시간으로 verification 루프의 비용을 낮게 유지 가능.

---

### 3.2 VeriMAP: Verification-Aware Planning for Multi-Agent Systems

- **저자:** Tianyang Xu, Dan Zhang, Kushan Mitra, Estevam Hruschka
- **연도:** 2025
- **arXiv:** [2510.17109](https://arxiv.org/abs/2510.17109)
- **핵심 기법:** 태스크를 분해할 때 subtask 의존성을 모델링하고, planner가 정의한 통과 기준을 Python 코드와 자연어로 인코딩된 verification function(VF)으로 표현. 계획 단계에서부터 검증을 내장하여, 각 subtask 완료 후 자동으로 VF를 실행. 외부 레이블이나 어노테이션 없이 작동.
- **측정된 개선:**
  - Single-agent 및 multi-agent baseline 대비 **전반적 성능 향상**
  - 시스템 robustness와 interpretability 개선
  - Cascading coordination error 감소 (multi-agent 실패의 주요 원인 해결)
- **하네스 적용 가능성:** Brief-architect가 태스크를 분해할 때 각 subtask에 대한 verification function을 함께 생성하도록 확장. 예: "API 엔드포인트 추가" subtask에 "해당 route가 200 반환하는지 확인하는 테스트" VF를 자동 생성. Orchestrator가 subagent 완료 후 VF를 실행하여 pass/fail을 판정하고, 실패 시 repair 루프 진입.

---

## 4. 종합: 하네스 파이프라인에 대한 적용 권장 사항

```
[Brief-Architect]  -- VeriMAP: 태스크 분해 시 verification function 동시 생성
       |
       v
[Orchestrator]     -- LLMCompiler: 독립 subtask DAG 기반 병렬 디스패치
       |              BAMAS/RouteLLM: 모델 라우팅 (난이도별 모델 선택)
       |              Evolving Orchestration: RL 기반 동적 agent 순서 조정
       v
[Subagents]        -- PASTE: 반복 tool-call 패턴 기반 투기적 실행
       |              AgentDiet: trajectory에서 불필요 정보 실시간 제거
       |              CodeCoR: 다중 후보 생성 + pruning + self-reflection
       v
[Verifier]         -- CodeX-Verify: 다중 전문 검증 agent 앙상블
                      VeriMAP VF: architect가 정의한 verification function 실행
```

### 우선순위 권장 사항

| 순위 | 기법 | 예상 효과 | 구현 난이도 |
|------|------|-----------|-------------|
| 1 | **Model routing (RouteLLM/BAMAS)** | 비용 50-86% 절감 | 낮음 - 라우터 모듈 추가 |
| 2 | **Parallel subagent dispatch (LLMCompiler)** | latency 2-3.7x 감소 | 중간 - DAG 스케줄러 구현 |
| 3 | **Trajectory reduction (AgentDiet)** | 비용 21-36% 추가 절감 | 낮음 - reflection wrapper 추가 |
| 4 | **Multi-agent verification (CodeX-Verify)** | 검증 정확도 +40pp | 중간 - 전문 검증 agent 설계 |
| 5 | **Verification-aware planning (VeriMAP)** | 품질 + robustness 향상 | 중간 - architect 프롬프트 확장 |
| 6 | **Speculative tool execution (PASTE)** | latency 48% 감소 | 높음 - 패턴 학습 인프라 필요 |
| 7 | **Self-reflective code gen (CodeCoR)** | Pass@1 77-95% | 중간 - multi-candidate 생성 루프 |
| 8 | **Evolving orchestration** | 동적 최적화 | 높음 - RL 학습 파이프라인 필요 |

---

## 참고 문헌

1. Kim, S. et al. "An LLM Compiler for Parallel Function Calling." ICML 2024. arXiv:2312.04511
2. Yang, L. et al. "BAMAS: Structuring Budget-Aware Multi-Agent Systems." AAAI 2026. arXiv:2511.21572
3. Ong, I. et al. "RouteLLM: Learning to Route LLMs with Preference Data." ICLR 2025. arXiv:2406.18665
4. Sui, Y. et al. "Act While Thinking: Accelerating LLM Agents via Pattern-Aware Speculative Tool Execution." 2026. arXiv:2603.18897
5. Xiao, Y.-A. et al. "Reducing Cost of LLM Agents with Trajectory Reduction." FSE 2026. arXiv:2509.23586
6. Pan, R. et al. "CodeCoR: An LLM-Based Self-Reflective Multi-Agent Framework for Code Generation." 2025. arXiv:2501.07811
7. Rajan, S. "Multi-Agent Code Verification via Information Theory." 2025. arXiv:2511.16708
8. Xu, T. et al. "Verification-Aware Planning for Multi-Agent Systems." 2025. arXiv:2510.17109

### 추가 관련 연구

- Wang, P. "SkyAPI: Cost-Effective API Orchestration for Compound LLM Serving." UIUC Thesis, 2025. (multi-agent DAG 기반 stage-level MILP 최적화, prefix-aware 스케줄링)
- "AgentOpt v0.1: Client-Side Optimization for LLM Agent Pipelines." 2026. arXiv:2604.06296 (end-to-end agent pipeline에서의 결합된 routing 결정)
- "Semantic Caching and Intent-Driven Context Optimization for Multi-Agent NL-to-Code Systems." 2026. arXiv:2601.11687 (LLM 기반 semantic cache, 67% hit rate, 40-60% token 절감)
