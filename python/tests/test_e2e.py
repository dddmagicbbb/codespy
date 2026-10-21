"""E2E 통합 테스트 — Phase 1~3 전체 파이프라인.

main.py를 subprocess로 직접 실행하여 실제 분석 흐름을 검증합니다.
"""

import json
import os
import subprocess
import sys
import tempfile
import shutil

import pytest

PYTHON = sys.executable
ROOT   = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
MAIN   = os.path.join(ROOT, 'main.py')
SAMPLES = os.path.join(os.path.dirname(__file__), 'samples')


def run_phase(phase: str, source_dir: str, timeout: int = 60) -> dict:
    """main.py를 subprocess로 실행하고 JSON 결과를 반환합니다."""
    result = subprocess.run(
        [PYTHON, MAIN, '--source', source_dir, '--phase', phase],
        capture_output=True,
        text=True,
        encoding='utf-8',
        errors='replace',
        timeout=timeout,
        cwd=ROOT,
    )
    assert result.returncode == 0, (
        f"Phase {phase} 실패 (returncode={result.returncode})\n"
        f"STDOUT:\n{result.stdout[-2000:]}\n"
        f"STDERR:\n{result.stderr[-1000:]}"
    )
    return result.stdout


def extract_json_from_output(stdout: str) -> dict:
    """__CODESPY_JSON_START__ 마커에서 JSON을 추출합니다."""
    start = stdout.find('__CODESPY_JSON_START__')
    end   = stdout.find('__CODESPY_JSON_END__')
    if start < 0 or end < 0:
        # Phase 1은 마커 없이 JSON RESULT 블록 사용
        start = stdout.find('── JSON RESULT')
        end2  = stdout.find('────────────────────────────────────────────────────────────', start + 1)
        if start >= 0 and end2 >= 0:
            raw = stdout[start + len('── JSON RESULT ─────────────────────────────────────────────'):end2].strip()
            return json.loads(raw)
        pytest.fail("JSON 결과 마커를 찾을 수 없습니다")
    raw = stdout[start + len('__CODESPY_JSON_START__'):end].strip()
    return json.loads(raw)


# ── Phase 1 E2E ──────────────────────────────────────────────────────────────

class TestPhase1E2E:

    def test_phase1_runs_on_samples(self):
        stdout = run_phase('1', SAMPLES)
        assert '[CODESPY] Phase 1 PoC 완료.' in stdout

    def test_phase1_detects_java_files(self):
        stdout = run_phase('1', SAMPLES)
        # .java 파일이 최소 3개 이상 감지되어야 함
        assert '.java' in stdout

    def test_phase1_no_crash_on_empty_dir(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            result = subprocess.run(
                [PYTHON, MAIN, '--source', tmpdir, '--phase', '1'],
                capture_output=True, text=True, encoding='utf-8',
                errors='replace', timeout=30, cwd=ROOT,
            )
            assert result.returncode == 0


# ── Phase 2 E2E ──────────────────────────────────────────────────────────────

class TestPhase2E2E:

    def test_phase2_runs(self):
        stdout = run_phase('2', SAMPLES)
        assert '[CODESPY] Phase 2 완료.' in stdout

    def test_phase2_extracts_sql(self):
        stdout = run_phase('2', SAMPLES)
        assert 'SQL 추출:' in stdout
        # SQL이 최소 1건 이상 추출
        for line in stdout.splitlines():
            if 'SQL 추출:' in line:
                nums = [c for c in line if c.isdigit()]
                count = int(''.join(nums)) if nums else 0
                assert count >= 1, f"SQL 추출 건수가 0입니다: {line}"
                break

    def test_phase2_json_output(self):
        stdout = run_phase('2', SAMPLES)
        # Phase 2는 JSON RESULT 블록 출력
        assert '"phase": 2' in stdout
        assert '"status": "SUCCESS"' in stdout

    def test_phase2_no_syntax_failures(self):
        stdout = run_phase('2', SAMPLES)
        # 샘플 파일에서 구문 오류가 없어야 함
        assert '"SYNTAX_ERROR"' not in stdout

    def test_phase2_parse_failures_zero(self):
        stdout = run_phase('2', SAMPLES)
        assert '"parse_failures": 0' in stdout


# ── Phase 3 E2E ──────────────────────────────────────────────────────────────

class TestPhase3E2E:

    def test_phase3_runs(self):
        stdout = run_phase('3', SAMPLES)
        assert '[CODESPY] Phase 3 완료.' in stdout

    def test_phase3_json_marker(self):
        stdout = run_phase('3', SAMPLES)
        assert '__CODESPY_JSON_START__' in stdout
        assert '__CODESPY_JSON_END__' in stdout

    def test_phase3_json_structure(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        assert data['phase'] == 3
        assert data['status'] == 'SUCCESS'
        assert 'chain' in data
        assert 'endpoints' in data['chain']
        assert 'summary' in data['chain']

    def test_phase3_finds_endpoints(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        endpoints = data['chain']['endpoints']
        assert len(endpoints) > 0, "샘플에서 엔드포인트가 최소 1개 이상 감지되어야 합니다"

    def test_phase3_finds_controller(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        assert data['controller_count'] >= 1

    def test_phase3_finds_jsp_urls(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        assert data['jsp_url_count'] >= 1

    def test_phase3_chain_links_to_service(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        endpoints = data['chain']['endpoints']
        # 서비스 연결이 있는 엔드포인트가 최소 1개
        endpoints_with_services = [ep for ep in endpoints if ep.get('services')]
        assert len(endpoints_with_services) >= 1, "서비스가 연결된 엔드포인트가 없습니다"

    def test_phase3_tables_found(self):
        stdout = run_phase('3', SAMPLES)
        data = extract_json_from_output(stdout)
        summary = data['chain']['summary']
        assert summary.get('unique_tables', 0) >= 1, "DB 테이블이 감지되어야 합니다"

    def test_phase3_sqlite_cache_created(self):
        stdout = run_phase('3', SAMPLES)
        cache_db = os.path.join(SAMPLES, '.codespy', 'cache.db')
        assert os.path.exists(cache_db), "SQLite 캐시 파일이 생성되어야 합니다"

    def test_phase3_cache_loadable(self):
        """캐시에 저장된 결과를 재로드할 수 있어야 합니다."""
        run_phase('3', SAMPLES)
        sys.path.insert(0, ROOT)
        from engine.cache import load_result
        result = load_result(SAMPLES, 3)
        assert result is not None
        assert result['phase'] == 3


# ── 예외 처리 강화 E2E ────────────────────────────────────────────────────────

class TestRobustness:

    def test_handles_binary_file_gracefully(self):
        """바이너리 파일이 포함된 폴더에서도 정상 동작해야 합니다."""
        with tempfile.TemporaryDirectory() as tmpdir:
            # 유효한 Java 파일
            shutil.copy(os.path.join(SAMPLES, 'SampleUserService.java'), tmpdir)
            # 바이너리 파일 (Java 파싱 불가)
            bin_path = os.path.join(tmpdir, 'corrupt.java')
            with open(bin_path, 'wb') as f:
                f.write(bytes(range(256)) * 100)

            result = subprocess.run(
                [PYTHON, MAIN, '--source', tmpdir, '--phase', '2'],
                capture_output=True, text=True, encoding='utf-8',
                errors='replace', timeout=30, cwd=ROOT,
            )
            # 크래시 없이 종료되어야 함
            assert result.returncode == 0, f"바이너리 파일에서 크래시 발생: {result.stderr}"

    def test_handles_empty_java_file(self):
        """빈 Java 파일에서 크래시 없이 동작해야 합니다."""
        with tempfile.TemporaryDirectory() as tmpdir:
            shutil.copy(os.path.join(SAMPLES, 'SampleUserService.java'), tmpdir)
            empty_path = os.path.join(tmpdir, 'Empty.java')
            open(empty_path, 'w').close()

            result = subprocess.run(
                [PYTHON, MAIN, '--source', tmpdir, '--phase', '2'],
                capture_output=True, text=True, encoding='utf-8',
                errors='replace', timeout=30, cwd=ROOT,
            )
            assert result.returncode == 0

    def test_invalid_phase_exits_nonzero(self):
        result = subprocess.run(
            [PYTHON, MAIN, '--source', SAMPLES, '--phase', '99'],
            capture_output=True, text=True, encoding='utf-8',
            errors='replace', timeout=10, cwd=ROOT,
        )
        assert result.returncode != 0
        assert 'ERROR' in result.stdout or 'error' in result.stdout.lower()

    def test_nonexistent_source_exits_nonzero(self):
        result = subprocess.run(
            [PYTHON, MAIN, '--source', '/nonexistent/path/xyz', '--phase', '2'],
            capture_output=True, text=True, encoding='utf-8',
            errors='replace', timeout=10, cwd=ROOT,
        )
        assert result.returncode != 0
