/* =========================================================
   RESULTS.JS
   Seervi International School — SIS ERP Portal
   Public results lookup (no login).

   Same Result Ecosystem as Teacher / Student / Parent:
   1) Preferred: examResults where status == 'published'
   2) Fallback: legacy 'results' collection

   Draft / unpublished examResults are never shown.
   ========================================================= */

import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', function () {

  var searchTabs    = document.querySelectorAll('.search-tab');
  var rollPanel     = document.querySelector('[data-panel="roll"]');
  var sisPanel      = document.querySelector('[data-panel="sis"]');
  var searchForm    = document.getElementById('resultSearchForm');
  var resultWrapper = document.getElementById('resultCardWrapper');
  var submitBtn     = document.getElementById('resultSearchSubmitBtn');

  if (!searchForm) return;

  /* -----------------------------------------------------
     TAB SWITCHING: Roll Number vs SIS ID
  ----------------------------------------------------- */
  searchTabs.forEach(function (tab) {
    tab.addEventListener('click', function () {
      searchTabs.forEach(function (t) {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tab.classList.add('active');
      tab.setAttribute('aria-selected', 'true');

      var mode = tab.getAttribute('data-tab');

      if (mode === 'roll') {
        if (rollPanel) rollPanel.style.display = '';
        if (sisPanel) sisPanel.style.display = 'none';
        var rn = document.getElementById('rollNumber');
        var si = document.getElementById('sisId');
        if (rn) rn.setAttribute('required', 'required');
        if (si) si.removeAttribute('required');
      } else {
        if (rollPanel) rollPanel.style.display = 'none';
        if (sisPanel) sisPanel.style.display = '';
        var rn2 = document.getElementById('rollNumber');
        var si2 = document.getElementById('sisId');
        if (si2) si2.setAttribute('required', 'required');
        if (rn2) rn2.removeAttribute('required');
      }
    });
  });

  /* -----------------------------------------------------
     FORM SUBMIT — structured examResults first, then legacy
  ----------------------------------------------------- */
  searchForm.addEventListener('submit', async function (e) {
    e.preventDefault();

    var activeTab = document.querySelector('.search-tab.active').getAttribute('data-tab');
    var idValue = activeTab === 'roll'
      ? document.getElementById('rollNumber').value.trim()
      : document.getElementById('sisId').value.trim();
    var classValue = document.getElementById('resultClass').value;

    if (!idValue) {
      alert(activeTab === 'roll' ? 'Please enter a roll number.' : 'Please enter a SIS ID.');
      return;
    }
    if (!classValue) {
      alert('Please select a class.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.querySelector('.btn-label').textContent = 'Searching...';
    resultWrapper.hidden = true;

    try {
      var fieldName = activeTab === 'roll' ? 'rollNumber' : 'studentId';

      // 1) Structured ecosystem — published only
      var structured = await fetchPublishedExamResults(fieldName, idValue, classValue);

      if (structured.length > 0) {
        renderStructuredResults(structured, activeTab, idValue);
        return;
      }

      // 2) Legacy collection
      var legacy = await fetchLegacyResult(fieldName, idValue, classValue);
      if (legacy) {
        renderLegacyResult(legacy, activeTab, idValue);
        return;
      }

      showNotFound(activeTab, idValue);

    } catch (err) {
      console.error(err);
      alert('Could not search right now: ' + err.message);
    } finally {
      submitBtn.disabled = false;
      submitBtn.querySelector('.btn-label').textContent = 'Search Result';
    }
  });

  async function fetchPublishedExamResults(fieldName, idValue, classValue) {
    // Query published examResults by rollNumber or studentId
    var q = query(
      collection(db, 'examResults'),
      where(fieldName, '==', idValue),
      where('status', '==', 'published')
    );
    var snapshot = await getDocs(q);
    var list = [];
    snapshot.forEach(function (docSnap) {
      var d = docSnap.data();
      d._id = docSnap.id;
      // Prefer class match; still keep others if user confirms later via list
      list.push(d);
    });

    if (list.length === 0) return [];

    var classMatched = list.filter(function (d) {
      return !d.class || d.class === classValue;
    });

    // If some match selected class, use those; otherwise keep all published for this ID
    var chosen = classMatched.length ? classMatched : list;

    chosen.sort(function (a, b) {
      var pa = Number(a.percentage) || 0;
      var pb = Number(b.percentage) || 0;
      if (pb !== pa) return pb - pa;
      return (b.examName || '').localeCompare(a.examName || '');
    });

    return chosen;
  }

  async function fetchLegacyResult(fieldName, idValue, classValue) {
    var q = query(collection(db, 'results'), where(fieldName, '==', idValue));
    var snapshot = await getDocs(q);
    if (snapshot.empty) return null;

    var matchDoc = snapshot.docs[0];
    snapshot.forEach(function (docSnap) {
      if (docSnap.data().class === classValue) matchDoc = docSnap;
    });

    var data = matchDoc.data();
    if (data.class && data.class !== classValue) {
      var proceed = confirm(
        'A result was found for this ID, but under "' + data.class + '" instead of "' + classValue +
        '". Show it anyway?'
      );
      if (!proceed) return null;
    }
    return data;
  }

  function showNotFound(activeTab, idValue) {
    resultWrapper.hidden = false;
    resultWrapper.classList.add('in-view');
    document.getElementById('resultCard').innerHTML =
      '<div style="padding:40px; text-align:center;">' +
        '<p style="font-size:15px; color:var(--color-text-muted);">' +
        'No published result found for ' + (activeTab === 'roll' ? 'Roll Number' : 'SIS ID') +
        ' <strong>' + escapeHtml(idValue) + '</strong>. ' +
        'The result may not have been published yet, or the ID may be incorrect.' +
        '</p>' +
      '</div>';
    resultWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  /* -----------------------------------------------------
     RENDER — structured published exams (one or many)
  ----------------------------------------------------- */
  function renderStructuredResults(exams, activeTab, idValue) {
    var primary = exams[0];
    var studentName = primary.studentName || '—';
    var metaParts = [];
    if (primary.rollNumber) metaParts.push('Roll: ' + primary.rollNumber);
    if (primary.studentId) metaParts.push('SIS: ' + primary.studentId);
    if (primary.class) metaParts.push('Class: ' + primary.class + (primary.section && primary.section !== 'all' ? '-' + primary.section : ''));

    var examsHtml = exams.map(function (exam, idx) {
      var subjects = exam.subjects || [];
      var rows = subjects.map(function (s) {
        var grade = s.grade || gradeFor(s.marks, s.max);
        return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.marks + '</td><td>' + s.max + '</td><td>' + escapeHtml(grade) + '</td></tr>';
      }).join('');

      var pct = exam.percentage != null ? exam.percentage : '—';
      var totalStr = (exam.total != null ? exam.total : '—') + ' / ' + (exam.maxTotal != null ? exam.maxTotal : '—');
      var overallPass = Number(exam.percentage) >= 33;

      return (
        '<div class="result-exam-block" style="margin-top:' + (idx === 0 ? '0' : '28px') + '; padding-top:' + (idx === 0 ? '0' : '20px') + ';' + (idx === 0 ? '' : 'border-top:1px solid var(--color-border);') + '">' +
          '<div style="display:flex; flex-wrap:wrap; align-items:center; justify-content:space-between; gap:10px; margin-bottom:12px;">' +
            '<div>' +
              '<h4 style="margin:0 0 4px; color:var(--color-primary);">' + escapeHtml(exam.examName || 'Examination') + '</h4>' +
              '<p style="margin:0; font-size:13px; color:var(--color-text-muted);">' +
                escapeHtml(exam.cycle || '') + (exam.session ? ' · ' + escapeHtml(exam.session) : '') +
              '</p>' +
            '</div>' +
            '<span class="result-status-badge ' + (overallPass ? 'pass' : 'fail') + '">' + (overallPass ? 'PASS' : 'FAIL') + '</span>' +
          '</div>' +
          '<div class="result-table-wrapper">' +
            '<table class="result-table">' +
              '<thead><tr><th>Subject</th><th>Marks Obtained</th><th>Max Marks</th><th>Grade</th></tr></thead>' +
              '<tbody>' + rows + '</tbody>' +
            '</table>' +
          '</div>' +
          '<div class="result-card-footer" style="margin-top:12px;">' +
            '<div class="result-total">' +
              '<span>Total: <strong>' + totalStr + '</strong></span>' +
              '<span>Percentage: <strong>' + pct + (pct !== '—' ? '%' : '') + '</strong></span>' +
              '<span>Grade: <strong>' + escapeHtml(exam.overallGrade || '—') + '</strong></span>' +
            '</div>' +
            '<button class="btn btn-accent ripple download-exam-btn" type="button" data-idx="' + idx + '">⬇ Download</button>' +
          '</div>' +
        '</div>'
      );
    }).join('');

    document.getElementById('resultCard').innerHTML =
      '<div class="result-card-header">' +
        '<div class="result-student-info">' +
          '<h3>' + escapeHtml(studentName) + '</h3>' +
          '<p>' + escapeHtml(metaParts.join(' · ')) + '</p>' +
          '<p style="font-size:12px; color:var(--color-text-muted); margin-top:6px;">Published examinations only</p>' +
        '</div>' +
      '</div>' +
      examsHtml;

    resultWrapper.hidden = false;
    resultWrapper.classList.add('in-view');
    resultWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });

    document.querySelectorAll('.download-exam-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var i = parseInt(btn.getAttribute('data-idx'), 10);
        var exam = exams[i];
        if (!exam) return;
        var subjects = exam.subjects || [];
        var total = exam.total != null ? exam.total : subjects.reduce(function (s, x) { return s + (x.marks || 0); }, 0);
        var maxTotal = exam.maxTotal != null ? exam.maxTotal : subjects.reduce(function (s, x) { return s + (x.max || 0); }, 0);
        var percentage = exam.percentage != null ? exam.percentage : (maxTotal > 0 ? ((total / maxTotal) * 100).toFixed(1) : '0');
        var overallPass = Number(percentage) >= 33;
        downloadResultSlip(
          {
            studentName: exam.studentName,
            rollNumber: exam.rollNumber,
            studentId: exam.studentId,
            class: exam.class,
            examName: exam.examName,
            cycle: exam.cycle,
            session: exam.session
          },
          subjects,
          total,
          maxTotal,
          percentage,
          overallPass
        );
      });
    });
  }

  /* -----------------------------------------------------
     RENDER — legacy results doc
  ----------------------------------------------------- */
  function renderLegacyResult(data, activeTab, idValue) {
    var subjects = data.subjects || [];
    var total = subjects.reduce(function (sum, s) { return sum + (s.marks || 0); }, 0);
    var maxTotal = subjects.reduce(function (sum, s) { return sum + (s.max || 0); }, 0);
    var percentage = maxTotal > 0 ? ((total / maxTotal) * 100).toFixed(1) : '0';
    var overallPass = subjects.length > 0 && subjects.every(function (s) {
      return s.max > 0 && (s.marks / s.max) * 100 >= 33;
    });

    var rows = subjects.map(function (s) {
      var grade = gradeFor(s.marks, s.max);
      return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.marks + '</td><td>' + s.max + '</td><td>' + grade + '</td></tr>';
    }).join('');

    var meta = [];
    if (data.rollNumber) meta.push('Roll: ' + data.rollNumber);
    if (data.studentId) meta.push('SIS: ' + data.studentId);
    if (data.class) meta.push('Class: ' + data.class);

    document.getElementById('resultCard').innerHTML =
      '<div class="result-card-header">' +
        '<div class="result-student-info">' +
          '<h3 id="resultStudentName">' + escapeHtml(data.studentName || '—') + '</h3>' +
          '<p id="resultStudentMeta">' + escapeHtml(meta.join(' · ')) + '</p>' +
        '</div>' +
        '<span class="result-status-badge ' + (overallPass ? 'pass' : 'fail') + '" id="resultStatusBadge">' +
          (overallPass ? 'PASS' : 'FAIL') +
        '</span>' +
      '</div>' +
      '<div class="result-table-wrapper">' +
        '<table class="result-table" id="resultTable">' +
          '<thead><tr><th>Subject</th><th>Marks Obtained</th><th>Max Marks</th><th>Grade</th></tr></thead>' +
          '<tbody id="resultTableBody">' + rows + '</tbody>' +
        '</table>' +
      '</div>' +
      '<div class="result-card-footer">' +
        '<div class="result-total">' +
          '<span>Total: <strong id="resultTotal">' + total + ' / ' + maxTotal + '</strong></span>' +
          '<span>Percentage: <strong id="resultPercentage">' + percentage + '%</strong></span>' +
        '</div>' +
        '<button class="btn btn-accent ripple" id="downloadResultBtn" type="button">⬇ Download Result</button>' +
      '</div>';

    resultWrapper.hidden = false;
    resultWrapper.classList.add('in-view');
    resultWrapper.scrollIntoView({ behavior: 'smooth', block: 'center' });

    var downloadBtn = document.getElementById('downloadResultBtn');
    if (downloadBtn) {
      downloadBtn.addEventListener('click', function () {
        downloadResultSlip(data, subjects, total, maxTotal, percentage, overallPass);
      });
    }
  }

  function gradeFor(marks, max) {
    if (!max || max <= 0) return '—';
    var pct = (marks / max) * 100;
    if (pct >= 90) return 'A+';
    if (pct >= 75) return 'A';
    if (pct >= 60) return 'B';
    if (pct >= 45) return 'C';
    if (pct >= 33) return 'D';
    return 'E';
  }

  function downloadResultSlip(data, subjects, total, maxTotal, percentage, overallPass) {
    var lines = [];
    lines.push('SEERVI INTERNATIONAL SCHOOL — RESULT SLIP');
    lines.push('Jaitaran, Beawar, Rajasthan');
    lines.push('----------------------------------------------------');
    lines.push('Student Name: ' + (data.studentName || '—'));
    if (data.rollNumber) lines.push('Roll Number: ' + data.rollNumber);
    if (data.studentId) lines.push('SIS ID: ' + data.studentId);
    lines.push('Class: ' + (data.class || '—'));
    if (data.examName) lines.push('Exam: ' + data.examName);
    if (data.cycle) lines.push('Cycle: ' + data.cycle);
    if (data.session) lines.push('Session: ' + data.session);
    lines.push('Status: ' + (overallPass ? 'PASS' : 'FAIL'));
    lines.push('----------------------------------------------------');
    lines.push('Subject               Marks     Max      Grade');

    subjects.forEach(function (s) {
      lines.push(
        String(s.name || '').padEnd(20, ' ') + '  ' +
        String(s.marks).padEnd(8, ' ') +
        String(s.max).padEnd(8, ' ') +
        (s.grade || gradeFor(s.marks, s.max))
      );
    });

    lines.push('----------------------------------------------------');
    lines.push('Total: ' + total + ' / ' + maxTotal);
    lines.push('Percentage: ' + percentage + '%');

    var blob = new Blob([lines.join('\n')], { type: 'text/plain' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'Result_' + (data.studentId || data.rollNumber || 'student') + '.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

});
