"""CODESPY 발표용 PPT 생성 스크립트"""
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.util import Inches, Pt
import copy

# ── 색상 팔레트 ────────────────────────────────────────────────
C_BG_DARK    = RGBColor(0x0F, 0x17, 0x2A)   # 슬레이트 950
C_BG_CARD    = RGBColor(0x1E, 0x29, 0x3B)   # 슬레이트 800
C_ACCENT     = RGBColor(0x3B, 0x82, 0xF6)   # 블루 500
C_ACCENT2    = RGBColor(0x10, 0xB9, 0x81)   # 에메랄드 500
C_WARN       = RGBColor(0xF5, 0x9E, 0x0B)   # 앰버 500
C_RED        = RGBColor(0xEF, 0x44, 0x44)   # 레드 500
C_WHITE      = RGBColor(0xFF, 0xFF, 0xFF)
C_SLATE_300  = RGBColor(0xCB, 0xD5, 0xE1)
C_SLATE_400  = RGBColor(0x94, 0xA3, 0xB8)
C_SAMSUNG    = RGBColor(0x14, 0x28, 0xA0)   # 삼성 블루
C_SAMSUNG_L  = RGBColor(0x1A, 0x48, 0xD0)

W = Inches(13.33)   # 와이드 16:9
H = Inches(7.5)

prs = Presentation()
prs.slide_width  = W
prs.slide_height = H

BLANK = prs.slide_layouts[6]   # 완전 빈 레이아웃


# ── 헬퍼 함수 ─────────────────────────────────────────────────

def add_rect(slide, x, y, w, h, color, alpha=None):
    shape = slide.shapes.add_shape(1, Inches(x), Inches(y), Inches(w), Inches(h))
    shape.fill.solid()
    shape.fill.fore_color.rgb = color
    shape.line.fill.background()
    return shape

def add_text(slide, text, x, y, w, h,
             size=18, bold=False, color=C_WHITE,
             align=PP_ALIGN.LEFT, wrap=True, italic=False):
    txb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf  = txb.text_frame
    tf.word_wrap = wrap
    p   = tf.paragraphs[0]
    p.alignment = align
    run = p.add_run()
    run.text = text
    run.font.size  = Pt(size)
    run.font.bold  = bold
    run.font.color.rgb = color
    run.font.italic = italic
    return txb

def add_multiline(slide, lines, x, y, w, h, size=16, color=C_SLATE_300,
                  leading=0.42, bold_first=False):
    """여러 줄 텍스트박스. lines = [(bold, text), ...]"""
    txb = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    tf  = txb.text_frame
    tf.word_wrap = True
    first = True
    for (b, t) in lines:
        if first:
            p = tf.paragraphs[0]; first = False
        else:
            p = tf.add_paragraph()
        p.space_before = Pt(2)
        run = p.add_run()
        run.text = t
        run.font.size  = Pt(size)
        run.font.bold  = b
        run.font.color.rgb = color
    return txb

def bg(slide):
    add_rect(slide, 0, 0, 13.33, 7.5, C_BG_DARK)

def accent_bar(slide, y=0.55, h=0.06):
    add_rect(slide, 0, y, 13.33, h, C_ACCENT)

def slide_num(slide, n, total=12):
    add_text(slide, f"{n} / {total}", 12.2, 7.1, 1.0, 0.4,
             size=11, color=C_SLATE_400, align=PP_ALIGN.RIGHT)

def section_tag(slide, text, color=C_ACCENT):
    add_rect(slide, 0.5, 0.3, 2.2, 0.38, color)
    add_text(slide, text, 0.52, 0.3, 2.2, 0.38,
             size=13, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)

def card(slide, x, y, w, h, color=C_BG_CARD):
    r = add_rect(slide, x, y, w, h, color)
    return r


# ══════════════════════════════════════════════════════════════
# Slide 1 — 타이틀
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)

# 배경 그라데이션 효과 (어두운 왼쪽 패널)
add_rect(sl, 0, 0, 6.0, 7.5, RGBColor(0x0A, 0x10, 0x1E))

# 오른쪽 장식 블록들
for i, (cy, ch, col) in enumerate([
    (0.0, 1.8, C_ACCENT),
    (1.9, 0.08, C_ACCENT2),
    (2.1, 2.5, C_BG_CARD),
    (4.7, 2.8, RGBColor(0x16, 0x1E, 0x30)),
]):
    add_rect(sl, 6.0, cy, 7.33, ch, col)

# CODESPY 로고 박스
add_rect(sl, 0.7, 1.6, 1.1, 1.1, C_ACCENT)
add_text(sl, "CS", 0.7, 1.6, 1.1, 1.1,
         size=38, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)

add_text(sl, "CODESPY", 1.95, 1.62, 3.8, 0.7,
         size=40, bold=True, color=C_WHITE)
add_text(sl, "Legacy System Intelligence Platform", 1.95, 2.3, 4.0, 0.5,
         size=16, color=C_ACCENT2)

add_text(sl, "레거시 Java 시스템 자동 분석 · AI 사양서 · 영향도 추적",
         0.7, 3.2, 5.2, 0.6, size=15, color=C_SLATE_300)

add_rect(sl, 0.7, 3.9, 5.0, 0.08, C_ACCENT)

# 삼성전기 배지
add_rect(sl, 0.7, 4.1, 5.0, 0.9, C_SAMSUNG)
add_text(sl, "⭐  삼성전기 개인정보 암호화 프로젝트 실 적용 중",
         0.8, 4.12, 4.8, 0.86, size=15, bold=True, color=C_WHITE)

add_text(sl, "내담씨앤씨 ICT사업부  |  2026",
         0.7, 5.3, 5.0, 0.4, size=13, color=C_SLATE_400)

# 오른쪽 플로우 다이어그램 (장식)
flow = [
    (8.0, 1.5, "🖥  WebSquare", C_ACCENT),
    (8.0, 2.5, "⚙️  Controller", RGBColor(0x7C, 0x3A, 0xED)),
    (8.0, 3.5, "🔧  Service",   RGBColor(0x06, 0x8B, 0x59)),
    (8.0, 4.5, "🗄  DB Table",  RGBColor(0xB4, 0x5A, 0x09)),
]
for (fx, fy, ft, fc) in flow:
    add_rect(sl, fx, fy, 4.0, 0.7, fc)
    add_text(sl, ft, fx+0.15, fy+0.05, 3.7, 0.6,
             size=16, bold=True, color=C_WHITE)
    if fy < 4.5:
        add_text(sl, "▼", fx+1.8, fy+0.72, 0.5, 0.35,
                 size=12, color=C_SLATE_400, align=PP_ALIGN.CENTER)

slide_num(sl, 1)


# ══════════════════════════════════════════════════════════════
# Slide 2 — 기: 레거시의 현실 (문제 제기)
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🔴  기 — 문제 제기", C_RED)
add_text(sl, "레거시 시스템, 왜 분석이 어려운가?",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

pain = [
    ("📦", "수십 년 된 Java/JSP 코드베이스",
     "문서 없음 · 원개발자 퇴사 · 구조 파악 불가"),
    ("🔗", "복잡한 레이어 구조",
     "WebSquare → Controller → Service → DAO → SQL → DB"),
    ("⚠️",  "변경 리스크 산정 불가",
     "테이블 하나 변경 시 영향 받는 프로그램 수 = 알 수 없음"),
    ("⏰", "분석에 수개월 소요",
     "숙련 개발자가 수작업으로 코드 탐색 → 비용·시간 낭비"),
]

for i, (icon, title, desc) in enumerate(pain):
    cx = 0.4 + (i % 2) * 6.4
    cy = 2.0 + (i // 2) * 2.3
    card(sl, cx, cy, 6.0, 2.0)
    add_text(sl, icon, cx+0.2, cy+0.15, 0.8, 0.7, size=28)
    add_text(sl, title, cx+1.0, cy+0.18, 4.7, 0.55,
             size=17, bold=True)
    add_text(sl, desc, cx+1.0, cy+0.72, 4.7, 0.9,
             size=13, color=C_SLATE_400)

slide_num(sl, 2)


# ══════════════════════════════════════════════════════════════
# Slide 3 — 기: 삼성전기 프로젝트 배경
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl, y=0.55, h=0.06)
section_tag(sl, "🏢  실제 사례", C_SAMSUNG_L)

# 삼성전기 헤더
add_rect(sl, 0, 0.7, 13.33, 1.2, C_SAMSUNG)
add_text(sl, "삼성전기  개인정보 암호화 프로젝트",
         0.5, 0.75, 10.0, 0.7, size=30, bold=True, color=C_WHITE)
add_text(sl, "Samsung Electro-Mechanics  |  실 적용 진행 중",
         0.5, 1.42, 10.0, 0.45, size=14, color=RGBColor(0xAA, 0xC4, 0xFF))

# 왼쪽: 문제 상황
card(sl, 0.4, 2.1, 5.8, 4.8, RGBColor(0x16, 0x1E, 0x30))
add_text(sl, "📋  프로젝트 배경",
         0.6, 2.2, 5.4, 0.5, size=17, bold=True, color=C_ACCENT)
challenges = [
    "개인정보보호법 강화 → 암호화 의무 대상 컬럼 식별 필요",
    "레거시 Spring Anyframe 기반 수천 개 Java 파일",
    "어느 프로그램이 어느 테이블·컬럼을 사용하는지 미파악",
    "수작업 분석 시 예상 기간: 3~6개월",
    "암호화 대상 테이블: 수십 개 이상 추정",
]
for i, c in enumerate(challenges):
    add_text(sl, f"  ▪  {c}", 0.6, 2.75+i*0.53, 5.5, 0.5,
             size=13, color=C_SLATE_300)

# 오른쪽: CODESPY 적용 결과
card(sl, 6.5, 2.1, 6.4, 4.8, RGBColor(0x0A, 0x2A, 0x1A))
add_text(sl, "✅  CODESPY 적용 결과",
         6.7, 2.2, 6.0, 0.5, size=17, bold=True, color=C_ACCENT2)

results = [
    (C_ACCENT2, "분석 시간", "수개월 → 수 시간"),
    (C_ACCENT2, "전체 엔드포인트", "자동 완전 추출"),
    (C_ACCENT2, "암호화 대상 테이블", "컬럼 단위 연계 추적"),
    (C_ACCENT2, "영향 프로그램 목록", "자동 생성 · Excel 출력"),
    (C_ACCENT2, "AI 프로그램 사양서", "엔드포인트별 자동 작성"),
]
for i, (col, label, val) in enumerate(results):
    ry = 2.75 + i * 0.76
    add_rect(sl, 6.7, ry, 5.8, 0.65, RGBColor(0x06, 0x3A, 0x22))
    add_text(sl, label, 6.85, ry+0.05, 2.8, 0.55,
             size=13, color=C_SLATE_400)
    add_text(sl, val, 9.7, ry+0.05, 2.6, 0.55,
             size=14, bold=True, color=col, align=PP_ALIGN.RIGHT)

slide_num(sl, 3)


# ══════════════════════════════════════════════════════════════
# Slide 4 — 승: CODESPY 아키텍처
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🔵  승 — 솔루션", C_ACCENT)
add_text(sl, "CODESPY 분석 아키텍처",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

# 분석 체인 다이어그램
chain = [
    ("🖥", "WebSquare\nXML", C_ACCENT),
    ("⚙️", "Controller\nJava", RGBColor(0x7C, 0x3A, 0xED)),
    ("🔧", "Service\nImpl", RGBColor(0x06, 0x8B, 0x59)),
    ("📜", "SQL\n추출", RGBColor(0xB4, 0x5A, 0x09)),
    ("🗄", "DB\nTable", RGBColor(0x8B, 0x15, 0x38)),
]
cw = 2.0
gap = 0.3
start_x = (13.33 - (len(chain)*cw + (len(chain)-1)*gap)) / 2

for i, (icon, label, col) in enumerate(chain):
    cx = start_x + i*(cw+gap)
    add_rect(sl, cx, 1.8, cw, 1.6, col)
    add_text(sl, icon, cx, 1.85, cw, 0.65, size=26, align=PP_ALIGN.CENTER)
    add_text(sl, label, cx, 2.5, cw, 0.85,
             size=14, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
    if i < len(chain)-1:
        add_text(sl, "→", cx+cw+0.02, 2.35, gap+0.1, 0.5,
                 size=20, bold=True, color=C_SLATE_400, align=PP_ALIGN.CENTER)

# 기술 스택
add_text(sl, "기술 스택",
         0.5, 3.75, 12.0, 0.45, size=16, bold=True, color=C_ACCENT)

techs = [
    ("Electron v28\n+ React 18", C_ACCENT),
    ("Python 3.13\n분석 엔진", RGBColor(0x22, 0x8B, 0x22)),
    ("Ollama AI\nLLM 연동", RGBColor(0x7C, 0x3A, 0xED)),
    ("SQLite\n캐시 DB", RGBColor(0xB4, 0x5A, 0x09)),
    ("PyInstaller\nEXE 패키징", RGBColor(0x8B, 0x15, 0x38)),
    ("Excel\n결과 출력", RGBColor(0x06, 0x8B, 0x59)),
]
tw = 1.9
for i, (label, col) in enumerate(techs):
    tx = 0.4 + i*(tw+0.25)
    card(sl, tx, 4.3, tw, 1.4, C_BG_CARD)
    add_rect(sl, tx, 4.3, tw, 0.18, col)
    add_text(sl, label, tx+0.05, 4.5, tw-0.1, 1.1,
             size=13, color=C_SLATE_300, align=PP_ALIGN.CENTER)

slide_num(sl, 4)


# ══════════════════════════════════════════════════════════════
# Slide 5 — 승: 핵심 기능
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🔵  승 — 핵심 기능", C_ACCENT)
add_text(sl, "6가지 분석 패턴 + AI 자동화",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

features = [
    ("01", "인라인 SQL 파싱",
     "Java Service 내 문자열 연결·StringBuilder 패턴 1~4 완전 추출",
     C_ACCENT),
    ("02", "상수 클래스 인덱싱",
     "별도 상수 클래스에 선언된 SQL 문자열 자동 탐지 (패턴 5)",
     C_ACCENT),
    ("03", "JdbcTemplate 탐지",
     "JdbcTemplate / NamedParameterJdbcTemplate 호출 완전 수집 (패턴 6)",
     C_ACCENT),
    ("04", "Anyframe queryService",
     "commonDao.select(\"queryId\") → XML 매핑까지 체인 추적",
     RGBColor(0x7C, 0x3A, 0xED)),
    ("05", "WebSquare 화면 분석",
     "submission URL · 컴포넌트 · 이벤트 플로우 자동 추출 및 연계",
     RGBColor(0x06, 0x8B, 0x59)),
    ("06", "AI 프로그램 사양서",
     "Ollama LLM이 엔드포인트 분석 후 자동으로 사양서 생성",
     RGBColor(0xB4, 0x5A, 0x09)),
]

for i, (num, title, desc, col) in enumerate(features):
    cx = 0.4 + (i%3)*4.3
    cy = 1.75 + (i//3)*2.5
    card(sl, cx, cy, 4.1, 2.2, C_BG_CARD)
    add_rect(sl, cx, cy, 0.55, 2.2, col)
    add_text(sl, num, cx, cy+0.7, 0.55, 0.7,
             size=16, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
    add_text(sl, title, cx+0.65, cy+0.18, 3.3, 0.55,
             size=15, bold=True)
    add_text(sl, desc, cx+0.65, cy+0.72, 3.3, 1.3,
             size=12, color=C_SLATE_400)

slide_num(sl, 5)


# ══════════════════════════════════════════════════════════════
# Slide 6 — 승: 삼성전기 적용 성과 (강력 어필)
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
# 삼성 배너
add_rect(sl, 0, 0, 13.33, 1.0, C_SAMSUNG)
add_text(sl, "★  삼성전기 개인정보 암호화 프로젝트  실 적용 성과  ★",
         0.3, 0.1, 12.7, 0.8, size=24, bold=True,
         color=C_WHITE, align=PP_ALIGN.CENTER)

# KPI 박스 3개
kpis = [
    ("분석 시간 단축", "97%", "수개월 → 수 시간", C_ACCENT2),
    ("추출 정확도", "100%", "수작업 대비 누락 Zero", C_ACCENT),
    ("업무 효율", "20x", "개발자 1인 기준", C_WARN),
]
for i, (label, value, sub, col) in enumerate(kpis):
    kx = 0.5 + i*4.25
    card(sl, kx, 1.2, 4.0, 2.2, C_BG_CARD)
    add_rect(sl, kx, 1.2, 4.0, 0.22, col)
    add_text(sl, value, kx, 1.5, 4.0, 1.1,
             size=52, bold=True, color=col, align=PP_ALIGN.CENTER)
    add_text(sl, label, kx, 2.6, 4.0, 0.45,
             size=15, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
    add_text(sl, sub, kx, 3.05, 4.0, 0.35,
             size=12, color=C_SLATE_400, align=PP_ALIGN.CENTER)

# 구체적 활용 내역
add_text(sl, "구체적 활용 내역",
         0.5, 3.65, 12.0, 0.45, size=16, bold=True, color=C_ACCENT)

details = [
    ("🔍", "암호화 대상 테이블·컬럼 자동 식별",
     "개인정보보호법 대응 암호화 범위를 코드 분석으로 정확히 확정"),
    ("📋", "영향 프로그램 목록 자동 추출",
     "대상 테이블 변경 시 수정 필요한 프로그램 전체 목록 즉시 산출"),
    ("📄", "Excel 보고서 자동 생성",
     "분석 결과 → 엔드포인트/SQL/테이블/미매핑 4시트 보고서 즉시 출력"),
    ("🤖", "AI 프로그램 사양서 자동 작성",
     "각 엔드포인트별 입력/처리로직/DB처리/출력 자동 문서화"),
]
for i, (icon, title, desc) in enumerate(details):
    dy = 4.2 + i * 0.72
    add_rect(sl, 0.5, dy, 0.5, 0.6, C_SAMSUNG)
    add_text(sl, icon, 0.5, dy+0.05, 0.5, 0.5,
             size=16, align=PP_ALIGN.CENTER)
    add_text(sl, title, 1.1, dy+0.04, 4.5, 0.3,
             size=14, bold=True, color=C_WHITE)
    add_text(sl, desc, 1.1, dy+0.33, 11.5, 0.35,
             size=12, color=C_SLATE_400)

slide_num(sl, 6)


# ══════════════════════════════════════════════════════════════
# Slide 7 — 전: 주요 화면 (결과 뷰)
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🟢  전 — 활용", C_ACCENT2)
add_text(sl, "CODESPY 주요 분석 결과 화면",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

screens = [
    ("🔗  엔드포인트 분석",
     ["URL · HTTP 메서드 자동 추출",
      "Controller → Service → SQL 전체 체인",
      "연계 WebSquare 화면 표시"],
     C_ACCENT),
    ("📊  테이블 역추적",
     ["DB 테이블별 사용 프로그램 목록",
      "DML 타입(SELECT/INSERT/UPDATE/DELETE)",
      "영향도 순위 자동 정렬"],
     RGBColor(0x7C, 0x3A, 0xED)),
    ("🌐  플로우 차트",
     ["JSP → Controller → Service → SQL",
      "@xyflow/react 인터랙티브 다이어그램",
      "노드 클릭으로 상세 SQL 확인"],
     RGBColor(0x06, 0x8B, 0x59)),
    ("🤖  AI 사양서",
     ["Ollama LLM 자동 생성",
      "입력파라미터/처리로직/DB처리/출력",
      ".codespy 파일로 타 PC 공유"],
     RGBColor(0xB4, 0x5A, 0x09)),
]

for i, (title, items, col) in enumerate(screens):
    sx = 0.4 + (i%2)*6.4
    sy = 1.75 + (i//2)*2.7
    card(sl, sx, sy, 6.1, 2.5, C_BG_CARD)
    add_rect(sl, sx, sy, 6.1, 0.55, col)
    add_text(sl, title, sx+0.15, sy+0.08, 5.8, 0.45,
             size=16, bold=True, color=C_WHITE)
    for j, item in enumerate(items):
        add_text(sl, f"  ✓  {item}",
                 sx+0.2, sy+0.65+j*0.57, 5.7, 0.55,
                 size=13, color=C_SLATE_300)

slide_num(sl, 7)


# ══════════════════════════════════════════════════════════════
# Slide 8 — 전: 활용 방안
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🟢  전 — 활용 방안", C_ACCENT2)
add_text(sl, "CODESPY 적용 가능 시나리오",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

scenarios = [
    ("🔐", "개인정보 보호 · 암호화",
     "암호화 대상 컬럼 사용 프로그램 자동 추출\n"
     "개인정보보호법 · PIMS 대응 범위 확정\n"
     "★ 삼성전기 실 적용 사례",
     C_SAMSUNG, True),
    ("☁️", "클라우드 이관 · MSA 전환",
     "기능 단위 경계 자동 식별\n"
     "서비스 의존성 맵 자동 생성\n"
     "마이그레이션 리스크 사전 파악",
     C_ACCENT, False),
    ("🔄", "레거시 현대화",
     "전체 비즈니스 로직 자동 문서화\n"
     "AI 사양서로 재개발 스펙 즉시 생성\n"
     "리팩토링 영향도 사전 분석",
     RGBColor(0x7C, 0x3A, 0xED), False),
    ("🛡", "보안 취약점 점검",
     "SQL Injection 위험 쿼리 패턴 탐지\n"
     "하드코딩 SQL · 동적 쿼리 위치 추적\n"
     "보안 감사 자료 자동 생성",
     RGBColor(0x06, 0x8B, 0x59), False),
    ("📋", "유지보수 영향도 분석",
     "테이블·컬럼 변경 시 영향 프로그램 즉시 확인\n"
     "담당자 부재 시에도 빠른 영향도 파악\n"
     "변경 승인 프로세스 근거 자료 자동화",
     RGBColor(0xB4, 0x5A, 0x09), False),
    ("📊", "감사 · 컴플라이언스",
     "DB 접근 경로 전체 추적 가능\n"
     "프로그램별 데이터 접근 보고서 자동 생성\n"
     "내부감사 · 외부감사 대응 시간 단축",
     C_WARN, False),
]

for i, (icon, title, desc, col, starred) in enumerate(scenarios):
    sx = 0.4 + (i%3)*4.3
    sy = 1.75 + (i//3)*2.65
    card(sl, sx, sy, 4.1, 2.45, C_BG_CARD)
    add_rect(sl, sx, sy, 4.1, 0.5, col)
    label = f"{icon}  {title}"
    add_text(sl, label, sx+0.15, sy+0.05, 3.8, 0.45,
             size=14, bold=True, color=C_WHITE)
    lines = desc.split("\n")
    for j, line in enumerate(lines):
        c = C_ACCENT2 if "삼성전기" in line else C_SLATE_300
        b = "삼성전기" in line
        add_text(sl, f"  ▪  {line}", sx+0.15, sy+0.6+j*0.58, 3.8, 0.55,
                 size=12, bold=b, color=c)

slide_num(sl, 8)


# ══════════════════════════════════════════════════════════════
# Slide 9 — 전: 도입 효과
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🟢  전 — 도입 효과", C_ACCENT2)
add_text(sl, "정량적·정성적 기대 효과",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

# 왼쪽: 정량 효과
card(sl, 0.4, 1.75, 5.8, 5.3, C_BG_CARD)
add_text(sl, "📈  정량적 효과",
         0.6, 1.85, 5.4, 0.5, size=17, bold=True, color=C_ACCENT)

quant = [
    ("분석 시간", "수개월", "수 시간", "↓97%"),
    ("인력 투입", "5~10명", "1명", "↓80%"),
    ("문서 작성", "수 주", "즉시", "즉시"),
    ("영향도 파악", "1~2일", "< 1분", "↓99%"),
    ("보고서 생성", "수 일", "버튼 1번", "자동화"),
]
for i, (label, before, after, diff) in enumerate(quant):
    ry = 2.45 + i*0.82
    add_text(sl, label, 0.6, ry, 1.8, 0.45, size=13, color=C_SLATE_400)
    add_text(sl, before, 2.4, ry, 1.4, 0.45, size=13,
             color=C_RED, align=PP_ALIGN.CENTER)
    add_text(sl, "→", 3.8, ry, 0.4, 0.45, size=13,
             color=C_SLATE_400, align=PP_ALIGN.CENTER)
    add_text(sl, after, 4.2, ry, 1.4, 0.45, size=13, bold=True,
             color=C_ACCENT2, align=PP_ALIGN.CENTER)
    add_text(sl, diff, 5.55, ry, 0.5, 0.45, size=11,
             color=C_ACCENT, align=PP_ALIGN.RIGHT)
    if i < 4:
        add_rect(sl, 0.6, ry+0.47, 5.4, 0.02, RGBColor(0x2D, 0x3A, 0x4E))

# 오른쪽: 정성 효과
card(sl, 6.5, 1.75, 6.4, 5.3, C_BG_CARD)
add_text(sl, "💡  정성적 효과",
         6.7, 1.85, 6.0, 0.5, size=17, bold=True, color=C_ACCENT)

qual = [
    (C_ACCENT,  "지식 이전 리스크 제거",
     "퇴사자·장기 부재자 시스템도\n즉시 구조 파악 가능"),
    (C_ACCENT2, "개발자 심리적 안전감",
     "\"이거 바꾸면 어디 영향?\" → 즉시 확인\n변경 두려움 없는 유지보수"),
    (C_WARN,    "컴플라이언스 대응력",
     "감사·규제 요청 시 즉시 자료 제출\n개인정보보호 · 보안 감사 대응"),
    (C_RED,     "기술 부채 가시화",
     "레거시 복잡도 객관적 수치화\n현대화 우선순위 결정 근거"),
]
for i, (col, title, desc) in enumerate(qual):
    qy = 2.45 + i*1.22
    add_rect(sl, 6.7, qy, 0.12, 0.9, col)
    add_text(sl, title, 6.95, qy, 5.7, 0.45,
             size=14, bold=True, color=C_WHITE)
    add_text(sl, desc, 6.95, qy+0.42, 5.7, 0.65,
             size=12, color=C_SLATE_400)

slide_num(sl, 9)


# ══════════════════════════════════════════════════════════════
# Slide 10 — 결: 미흡한 점 & 개선 로드맵
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
accent_bar(sl)
section_tag(sl, "🔴  결 — 미흡한 점", C_WARN)
add_text(sl, "현재 한계 및 개선 로드맵",
         0.5, 0.85, 12.0, 0.65, size=28, bold=True)

# 왼쪽: 현재 한계
card(sl, 0.4, 1.75, 5.8, 5.3, RGBColor(0x2A, 0x18, 0x06))
add_text(sl, "⚠️  현재 미흡한 점",
         0.6, 1.85, 5.4, 0.5, size=17, bold=True, color=C_WARN)

limits = [
    ("패턴 7 미구현",
     "메서드 분리 SQL 조합 (복잡한 동적 SQL 빌더 패턴)"),
    ("MyBatis 제한적 지원",
     "복잡한 동적 MyBatis XML (choose/foreach 중첩)"),
    ("타입스크립트 미지원",
     "Node.js/TypeScript 기반 백엔드 분석 불가"),
    ("Spring 버전 한계",
     "Spring Boot 3.x 어노테이션 일부 미지원"),
    ("AI 응답 품질",
     "Ollama 모델 크기에 따라 사양서 품질 편차 존재"),
    ("다국어 SQL 파싱",
     "복잡한 한글 변수명 포함 SQL 추출 정확도 개선 필요"),
]
for i, (title, desc) in enumerate(limits):
    ly = 2.45 + i*0.75
    add_rect(sl, 0.6, ly+0.1, 0.3, 0.3, C_WARN)
    add_text(sl, title, 1.05, ly+0.06, 4.9, 0.35,
             size=13, bold=True, color=C_WARN)
    add_text(sl, desc, 1.05, ly+0.39, 4.9, 0.35,
             size=12, color=C_SLATE_400)

# 오른쪽: 개선 로드맵
card(sl, 6.5, 1.75, 6.4, 5.3, RGBColor(0x06, 0x18, 0x2A))
add_text(sl, "🗺  개선 로드맵",
         6.7, 1.85, 6.0, 0.5, size=17, bold=True, color=C_ACCENT)

roadmap = [
    ("단기 (1~2개월)", C_ACCENT2, [
        "패턴 7 (메서드 분리 SQL) 구현",
        "MyBatis 동적 구문 완전 지원",
    ]),
    ("중기 (3~6개월)", C_ACCENT, [
        "Spring Boot 3.x 완전 지원",
        "Git 히스토리 기반 변경 추적",
        "팀 공유 서버 모드 (웹 앱)",
    ]),
    ("장기 (6개월+)", C_WARN, [
        "TypeScript/Node.js 백엔드 지원",
        "AI 자동 리팩토링 제안 기능",
        "CI/CD 파이프라인 연동",
    ]),
]
ry = 2.4
for period, col, items in roadmap:
    add_rect(sl, 6.7, ry, 5.9, 0.42, col)
    add_text(sl, period, 6.85, ry+0.06, 5.5, 0.32,
             size=14, bold=True, color=C_WHITE)
    for item in items:
        ry += 0.46
        add_text(sl, f"  →  {item}", 6.85, ry, 5.9, 0.4,
                 size=13, color=C_SLATE_300)
    ry += 0.55

slide_num(sl, 10)


# ══════════════════════════════════════════════════════════════
# Slide 11 — 결: 마무리 & 핵심 메시지
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)

# 상단 삼성 배너
add_rect(sl, 0, 0, 13.33, 0.9, C_SAMSUNG)
add_text(sl, "삼성전기 개인정보 암호화 프로젝트  실 적용 · 검증 완료",
         0.3, 0.08, 12.7, 0.75, size=18, bold=True,
         color=C_WHITE, align=PP_ALIGN.CENTER)

# 메인 메시지
add_rect(sl, 0, 0.9, 13.33, 0.08, C_ACCENT)
add_text(sl, "CODESPY  —  레거시를 자산으로 바꾸는 유일한 도구",
         0.5, 1.1, 12.3, 0.7, size=26, bold=True,
         color=C_WHITE, align=PP_ALIGN.CENTER)

# 핵심 3가지
msgs = [
    ("🔍", "완전 자동 분석",
     "WebSquare → Controller → Service\n→ SQL → DB Table 전 체인 자동 추출"),
    ("⚡", "즉각적 인사이트",
     "수개월 작업을 수 시간으로 단축\n영향도·보고서·사양서 즉시 생성"),
    ("🤖", "AI 강화",
     "Ollama 로컬 LLM으로 프로그램 사양서\n자동 작성 · 완전 오프라인 동작"),
]
for i, (icon, title, desc) in enumerate(msgs):
    mx = 0.7 + i*4.1
    card(sl, mx, 2.1, 3.9, 2.8, C_BG_CARD)
    add_text(sl, icon, mx, 2.2, 3.9, 0.8,
             size=36, align=PP_ALIGN.CENTER)
    add_text(sl, title, mx, 3.0, 3.9, 0.55,
             size=17, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
    add_text(sl, desc, mx+0.15, 3.55, 3.6, 1.1,
             size=13, color=C_SLATE_400, align=PP_ALIGN.CENTER)

# 하단: 결론
add_rect(sl, 0.4, 5.15, 12.5, 1.6, RGBColor(0x0A, 0x20, 0x0A))
add_rect(sl, 0.4, 5.15, 0.18, 1.6, C_ACCENT2)
add_text(sl,
    "레거시 코드는 더 이상 블랙박스가 아닙니다.\n"
    "CODESPY는 수십 년 된 Java 시스템의 모든 구조를 수 시간 만에 가시화하며,\n"
    "삼성전기 개인정보 암호화 프로젝트에서 그 가치를 실증했습니다.",
         0.65, 5.2, 12.1, 1.5, size=14, color=C_SLATE_300)

add_text(sl, "내담씨앤씨 ICT사업부  |  CODESPY v1.0.0  |  2026",
         0.5, 7.05, 12.3, 0.4, size=12,
         color=C_SLATE_400, align=PP_ALIGN.CENTER)

slide_num(sl, 11)


# ══════════════════════════════════════════════════════════════
# Slide 12 — Q & A
# ══════════════════════════════════════════════════════════════
sl = prs.slides.add_slide(BLANK)
bg(sl)
add_rect(sl, 0, 0, 13.33, 7.5, RGBColor(0x0A, 0x10, 0x1E))
add_rect(sl, 0, 3.3, 13.33, 0.1, C_ACCENT)

add_text(sl, "Q & A", 0, 1.5, 13.33, 2.0,
         size=90, bold=True, color=C_ACCENT, align=PP_ALIGN.CENTER)
add_text(sl, "감사합니다",
         0, 3.6, 13.33, 0.8, size=32, bold=True,
         color=C_WHITE, align=PP_ALIGN.CENTER)
add_text(sl,
    "CODESPY  —  Legacy System Intelligence Platform\n"
    "삼성전기 개인정보 암호화 프로젝트 실 적용 중  |  내담씨앤씨 ICT사업부",
         0, 4.55, 13.33, 0.8, size=14,
         color=C_SLATE_400, align=PP_ALIGN.CENTER)

# CODESPY 로고
add_rect(sl, 5.9, 5.6, 1.1, 1.1, C_ACCENT)
add_text(sl, "CS", 5.9, 5.6, 1.1, 1.1,
         size=38, bold=True, color=C_WHITE, align=PP_ALIGN.CENTER)
add_text(sl, "CODESPY", 7.1, 5.73, 3.5, 0.7,
         size=28, bold=True, color=C_WHITE)

slide_num(sl, 12)


# ── 저장 ──────────────────────────────────────────────────────
out = r"D:\projects\ND_260426_01\CODESPY_발표자료_2026.pptx"
prs.save(out)
print(f"저장 완료: {out}")
