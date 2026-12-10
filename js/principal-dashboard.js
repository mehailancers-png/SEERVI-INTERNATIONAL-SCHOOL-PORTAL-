/* =========================================================
   PRINCIPAL-DASHBOARD.JS
   Seervi International School — School Transparency Overview
   ========================================================= */

import { requireAuth, logOut } from "./auth.js";
import { wireNotificationBell } from "./notifications.js";
import { wireFeedbackUI } from "./feedback.js";
import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', function () {

  var authGuard = document.getElementById('authGuard');
  var mainContent = document.getElementById('main-content');

  requireAuth(['principal'], 'staff-login.html', function (user, profile) {
    authGuard.hidden = true;
    mainContent.hidden = false;
    initPrincipalDashboard(user, profile);
  });

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }

  function initPrincipalDashboard(user, profile) {
    wireNotificationBell(user.uid);
    wireFeedbackUI(user, profile);

    document.getElementById('navName').textContent = profile.name || 'Principal';
    document.getElementById('navAvatar').textContent = (profile.name || 'P').charAt(0).toUpperCase();

    document.getElementById('logoutBtn').addEventListener('click', async function () {
      await logOut();
      window.location.href = 'staff-login.html';
    });

    var prinOverviewDate = document.getElementById('prinOverviewDate');
    if (prinOverviewDate) {
      prinOverviewDate.value = new Date().toISOString().slice(0, 10);
    }

    /* ========== TOP STATS ========== */
    onSnapshot(collection(db, 'users'), function (snapshot) {
      var studentCount = 0, parentCount = 0, teacherCount = 0;
      snapshot.forEach(function (docSnap) {
        var d = docSnap.data();
        if (d.isDeleted === true) return;
        if (d.role === 'student') studentCount++;
        else if (d.role === 'parent') parentCount++;
        else if (d.role === 'staff' || d.role === 'principal') teacherCount++;
      });
      document.getElementById('statTotalStudents').textContent = studentCount;
      document.getElementById('statTotalParents').textContent = parentCount;
      document.getElementById('statTotalTeachers').textContent = teacherCount;
    }, function (err) { console.error('Users error:', err); });

    onSnapshot(collection(db, 'documents'), function (snapshot) {
      var pending = 0;
      snapshot.forEach(function (d) { if (d.data().status === 'pending') pending++; });
      document.getElementById('statPendingDocsP').textContent = pending;
    }, function (err) { console.error('Docs error:', err); });

    onSnapshot(collection(db, 'appointments'), function (snapshot) {
      var pending = 0;
      snapshot.forEach(function (d) { if (d.data().status === 'pending') pending++; });
      document.getElementById('statPendingApptsP').textContent = pending;
    }, function (err) { console.error('Appts error:', err); });

    /* ========== TODAY'S ATTENDANCE BY CLASS ========== */
    async function loadAttendanceOverview() {
      var tbody = document.getElementById('prinAttByClassBody');
      var dateVal = prinOverviewDate ? prinOverviewDate.value : new Date().toISOString().slice(0, 10);
      if (!tbody) return;

      tbody.innerHTML = '<tr><td colspan="7">Loading...</td></tr>';

      try {
        var q = query(collection(db, 'dailyAttendance'), where('date', '==', dateVal));
        var snap = await getDocs(q);

        if (snap.empty) {
          tbody.innerHTML = '<tr><td colspan="7">No attendance marked for this date yet.</td></tr>';
          document.getElementById('statTodayAttendancePct').textContent = '—';
          return;
        }

        var totalPresent = 0, totalStudents = 0;
        var rows = [];

        snap.forEach(function (docSnap) {
          var d = docSnap.data();
          var sum = d.summary || {};
          var present = sum.present || 0;
          var absent = sum.absent || 0;
          var leave = sum.leave || 0;
          var total = sum.total || (present + absent + leave);
          var pct = total > 0 ? ((present / total) * 100).toFixed(1) : '0';

          totalPresent += present;
          totalStudents += total;

          rows.push({
            className: d.class || '—',
            section: d.section || '—',
            present: present,
            absent: absent,
            leave: leave,
            pct: pct,
            markedBy: d.markedByName || '—'
          });
        });

        rows.sort(function (a, b) {
          return (a.className + a.section).localeCompare(b.className + b.section);
        });

        tbody.innerHTML = rows.map(function (r) {
          return '<tr>' +
            '<td>' + escapeHtml(r.className) + '</td>' +
            '<td>' + escapeHtml(r.section) + '</td>' +
            '<td>' + r.present + '</td>' +
            '<td>' + r.absent + '</td>' +
            '<td>' + r.leave + '</td>' +
            '<td><strong>' + r.pct + '%</strong></td>' +
            '<td>' + escapeHtml(r.markedBy) + '</td>' +
            '</tr>';
        }).join('');

        var overallPct = totalStudents > 0 ? ((totalPresent / totalStudents) * 100).toFixed(1) : '—';
        document.getElementById('statTodayAttendancePct').textContent = overallPct + (overallPct !== '—' ? '%' : '');
      } catch (err) {
        console.error(err);
        tbody.innerHTML = '<tr><td colspan="7">Error loading attendance.</td></tr>';
      }
    }

    loadAttendanceOverview();
    var loadAttBtn = document.getElementById('prinOverviewLoadAtt');
    if (loadAttBtn) loadAttBtn.addEventListener('click', loadAttendanceOverview);

    /* ========== SCHOOL-WIDE RESULTS (examinations + examResults) ========== */
    var publishedExamCache = []; // {id, data}

    async function loadRecentExams() {
      var list = document.getElementById('prinRecentExamsList');
      var select = document.getElementById('prinExamSelect');
      if (!list) return;
      try {
        var snap = await getDocs(query(collection(db, 'examinations'), where('status', '==', 'published'), limit(25)));
        publishedExamCache = [];

        if (snap.empty) {
          list.innerHTML = '<p class="list-empty-state">No exams published yet.</p>';
          if (select) select.innerHTML = '<option value="">No published exams</option>';
          var z1 = document.getElementById('prinStatPublishedExams');
          if (z1) z1.textContent = '0';
          return;
        }

        snap.forEach(function (docSnap) {
          publishedExamCache.push({ id: docSnap.id, data: docSnap.data() });
        });

        if (select) {
          select.innerHTML = '<option value="">Select a published exam…</option>' +
            publishedExamCache.map(function (item) {
              var e = item.data;
              var label = (e.name || 'Exam') + ' · ' + (e.class || '') +
                (e.section && e.section !== 'all' ? '-' + e.section : '') +
                ' · ' + (e.cycle || '');
              return '<option value="' + escapeHtml(item.id) + '">' + escapeHtml(label) + '</option>';
            }).join('');
        }

        list.innerHTML = publishedExamCache.map(function (item) {
          var e = item.data;
          return (
            '<div class="notice-item">' +
              '<span class="notice-item-icon">📊</span>' +
              '<div>' +
                '<h4>' + escapeHtml(e.name || 'Exam') + '</h4>' +
                '<p>' + escapeHtml(e.cycle || '') + ' · ' + escapeHtml(e.session || '') +
                ' · Class: ' + escapeHtml(e.class || '') +
                (e.section && e.section !== 'all' ? ' - ' + escapeHtml(e.section) : '') +
                ' · <span class="status-badge green">Published</span></p>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        var elEx = document.getElementById('prinStatPublishedExams');
        if (elEx) elEx.textContent = String(publishedExamCache.length);

        // Aggregate published result records (status == published only)
        try {
          var rSnap = await getDocs(query(collection(db, 'examResults'), where('status', '==', 'published'), limit(500)));
          var count = 0;
          var sumPct = 0;
          rSnap.forEach(function (d) {
            count++;
            sumPct += Number(d.data().percentage) || 0;
          });
          var elR = document.getElementById('prinStatPublishedResults');
          var elA = document.getElementById('prinStatAvgPercentage');
          if (elR) elR.textContent = String(count);
          if (elA) elA.textContent = count > 0 ? (sumPct / count).toFixed(1) + '%' : '—';
        } catch (aggErr) {
          console.warn('Result aggregate error', aggErr);
        }
      } catch (err) {
        console.error(err);
        list.innerHTML = '<p class="list-empty-state">Could not load exams.</p>';
      }
    }

    async function loadPrincipalExamResults() {
      var select = document.getElementById('prinExamSelect');
      var tbody = document.getElementById('prinExamResultsBody');
      if (!select || !tbody) return;
      var examId = select.value;
      if (!examId) {
        tbody.innerHTML = '<tr><td colspan="6">Select a published exam to view student-wise results.</td></tr>';
        return;
      }
      tbody.innerHTML = '<tr><td colspan="6">Loading...</td></tr>';
      try {
        var q = query(
          collection(db, 'examResults'),
          where('examId', '==', examId),
          where('status', '==', 'published')
        );
        var snap = await getDocs(q);
        if (snap.empty) {
          tbody.innerHTML = '<tr><td colspan="6">No published student results for this exam.</td></tr>';
          return;
        }
        var rows = [];
        snap.forEach(function (docSnap) {
          rows.push(docSnap.data());
        });
        rows.sort(function (a, b) {
          return (a.studentName || '').localeCompare(b.studentName || '');
        });
        tbody.innerHTML = rows.map(function (r) {
          return (
            '<tr>' +
              '<td>' + escapeHtml(r.studentName || '—') + '</td>' +
              '<td>' + escapeHtml(r.studentId || '—') + '</td>' +
              '<td>' + escapeHtml(r.class || '—') + (r.section && r.section !== 'all' ? '-' + escapeHtml(r.section) : '') + '</td>' +
              '<td>' + (r.total != null ? r.total : '—') + '/' + (r.maxTotal != null ? r.maxTotal : '—') + '</td>' +
              '<td>' + (r.percentage != null ? r.percentage + '%' : '—') + '</td>' +
              '<td>' + escapeHtml(r.overallGrade || '—') + '</td>' +
            '</tr>'
          );
        }).join('');
      } catch (err) {
        console.error(err);
        tbody.innerHTML = '<tr><td colspan="6" style="color:var(--color-red);">Could not load results. Check Firestore rules/indexes.</td></tr>';
      }
    }

    loadRecentExams();
    var prinLoadBtn = document.getElementById('prinLoadExamResultsBtn');
    if (prinLoadBtn) prinLoadBtn.addEventListener('click', loadPrincipalExamResults);

    /* ========== PENDING DOCUMENTS ========== */
    onSnapshot(query(collection(db, 'documents'), where('status', '==', 'pending'), limit(15)), function (snapshot) {
      var list = document.getElementById('prinPendingDocsList');
      if (!list) return;
      if (snapshot.empty) {
        list.innerHTML = '<p class="list-empty-state">No pending documents. All clear.</p>';
        return;
      }
      list.innerHTML = snapshot.docs.map(function (docSnap) {
        var d = docSnap.data();
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📄</span>' +
            '<div>' +
              '<h4>' + escapeHtml(d.studentName || d.documentType || 'Document') + '</h4>' +
              '<p>' + escapeHtml(d.documentType || 'Document') +
              (d.studentId ? ' · SIS: ' + escapeHtml(d.studentId) : '') +
              ' · <span class="status-badge gold">Pending</span></p>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }, function (err) {
      console.error(err);
      var list = document.getElementById('prinPendingDocsList');
      if (list) list.innerHTML = '<p class="list-empty-state">Could not load documents.</p>';
    });

    /* ========== RECENT NOTIFICATIONS ========== */
    onSnapshot(query(collection(db, 'notifications'), orderBy('createdAt', 'desc'), limit(10)), function (snapshot) {
      var list = document.getElementById('principalNotificationsList');
      if (!list) return;
      if (snapshot.empty) {
        list.innerHTML = '<p class="list-empty-state">No notifications sent yet.</p>';
        return;
      }
      list.innerHTML = snapshot.docs.map(function (docSnap) {
        var n = docSnap.data();
        var dateStr = n.createdAt && n.createdAt.toDate
          ? n.createdAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : '';
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📢</span>' +
            '<div><h4>' + escapeHtml(n.title || 'Notification') + '</h4>' +
            '<p>' + escapeHtml((n.body || '').slice(0, 120)) + (dateStr ? ' · ' + dateStr : '') + '</p></div>' +
          '</div>'
        );
      }).join('');
    }, function (err) {
      console.error(err);
      var list = document.getElementById('principalNotificationsList');
      if (list) list.innerHTML = '<p class="list-empty-state">Could not load notifications.</p>';
    });

    /* ========== APPOINTMENTS ========== */
    onSnapshot(query(collection(db, 'appointments'), limit(12)), function (snapshot) {
      var list = document.getElementById('prinAppointmentsList');
      if (!list) return;
      if (snapshot.empty) {
        list.innerHTML = '<p class="list-empty-state">No appointments yet.</p>';
        return;
      }
      list.innerHTML = snapshot.docs.map(function (docSnap) {
        var a = docSnap.data();
        var status = a.status || 'pending';
        var badge = status === 'approved' || status === 'accepted'
          ? '<span class="status-badge green">' + status + '</span>'
          : status === 'rejected'
            ? '<span class="status-badge red">' + status + '</span>'
            : '<span class="status-badge gold">' + status + '</span>';
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📅</span>' +
            '<div>' +
              '<h4>' + escapeHtml(a.parentName || a.studentName || 'Appointment') + '</h4>' +
              '<p>' + escapeHtml(a.reason || a.purpose || '') +
              (a.preferredDate ? ' · Date: ' + escapeHtml(a.preferredDate) : '') +
              ' · ' + badge + '</p>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }, function (err) {
      console.error(err);
      var list = document.getElementById('prinAppointmentsList');
      if (list) list.innerHTML = '<p class="list-empty-state">Could not load appointments.</p>';
    });

    /* ========== FEEDBACK ========== */
    onSnapshot(query(collection(db, 'feedback'), limit(10)), function (snapshot) {
      var list = document.getElementById('principalFeedbackList');
      if (!list) return;
      if (snapshot.empty) {
        list.innerHTML = '<p class="list-empty-state">No feedback yet.</p>';
        return;
      }
      list.innerHTML = snapshot.docs.map(function (docSnap) {
        var f = docSnap.data();
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">💬</span>' +
            '<div>' +
              '<h4>' + escapeHtml(f.subject || f.category || 'Feedback') + '</h4>' +
              '<p>' + escapeHtml((f.message || f.description || '').slice(0, 140)) +
              (f.submittedByName ? ' · ' + escapeHtml(f.submittedByName) : '') + '</p>' +
            '</div>' +
          '</div>'
        );
      }).join('');
    }, function (err) {
      console.error(err);
      var list = document.getElementById('principalFeedbackList');
      if (list) list.innerHTML = '<p class="list-empty-state">Could not load feedback.</p>';
    });
  }
});
