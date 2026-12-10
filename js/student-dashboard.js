/* =========================================================
   STUDENT-DASHBOARD.JS
   Seervi International School — SIS ERP Portal
   ========================================================= */

import { requireAuth, logOut, updateProfilePhoto, respondToLinkRequest } from "./auth.js";
import { wireNotificationBell } from "./notifications.js";
import { wireFeedbackUI } from "./feedback.js";
import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  getDoc,
  getDocs
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', function () {

  var authGuard = document.getElementById('authGuard');
  var mainContent = document.getElementById('main-content');

  requireAuth(['student', 'staff'], 'student-login.html', function (user, profile) {
    authGuard.hidden = true;
    mainContent.hidden = false;
    initDashboard(user, profile);
  });

  function initDashboard(user, profile) {
    wireNotificationBell(user.uid);

    var isPreview = profile.role === 'staff';
    if (isPreview) {
      var banner = document.createElement('div');
      banner.className = 'info-note-box warning';
      banner.style.margin = '0 0 24px';
      banner.innerHTML = '<span class="info-note-icon">🔍</span><span>' +
        '<strong>Staff Preview Mode</strong> — you are viewing the Student Dashboard as staff, under your own account. ' +
        'This does not show any real student\'s private data, and photo upload is disabled here.</span>';
      document.querySelector('.dashboard-main').prepend(banner);

      var avatarBtn = document.getElementById('avatarUploadBtn');
      var photoTrigger = document.getElementById('profilePhotoTrigger');
      if (avatarBtn) avatarBtn.hidden = true;
      if (photoTrigger) photoTrigger.style.pointerEvents = 'none';
    }

    /* -----------------------------------------------------
       NAV PROFILE SNIPPET
    ----------------------------------------------------- */
    document.getElementById('navName').textContent = profile.name || 'Student';
    document.getElementById('navAvatar').textContent = (profile.name || 'S').charAt(0).toUpperCase();

    /* -----------------------------------------------------
       PROFILE PHOTO
    ----------------------------------------------------- */
    var navAvatar = document.getElementById('navAvatar');
    var profilePhotoPlaceholder = document.querySelector('.profile-photo-placeholder');

    function renderAvatar(photoURL) {
      if (!photoURL) return;
      navAvatar.innerHTML = '<img src="' + photoURL + '" alt="Profile photo">';
      if (profilePhotoPlaceholder) {
        profilePhotoPlaceholder.innerHTML = '<img src="' + photoURL + '" alt="Profile photo" style="width:100%;height:100%;border-radius:50%;object-fit:cover;">';
      }
    }

    if (profile.photoURL) renderAvatar(profile.photoURL);

    var avatarUploadBtn = document.getElementById('avatarUploadBtn');
    var avatarFileInput = document.getElementById('avatarFileInput');
    var profilePhotoTrigger = document.getElementById('profilePhotoTrigger');

    avatarUploadBtn.addEventListener('click', function () { avatarFileInput.click(); });
    if (profilePhotoTrigger) {
      profilePhotoTrigger.addEventListener('click', function () { avatarFileInput.click(); });
      profilePhotoTrigger.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); avatarFileInput.click(); }
      });
    }
    avatarFileInput.addEventListener('change', async function () {
      var file = avatarFileInput.files && avatarFileInput.files[0];
      if (!file) return;
      avatarUploadBtn.textContent = '⏳';
      try {
        var url = await updateProfilePhoto(user.uid, file);
        renderAvatar(url);
      } catch (err) {
        alert('Could not update photo: ' + err.message);
      }
      avatarUploadBtn.textContent = '📷';
    });

    /* -----------------------------------------------------
       PROFILE PANEL
    ----------------------------------------------------- */
    document.getElementById('profileName').textContent = profile.name || '—';
    document.getElementById('profileEmail').textContent = profile.email || '—';
    document.getElementById('profileStudentId').textContent = 'SIS Student ID: ' + (profile.studentId || '—');
    document.getElementById('profileClass').textContent = 'Class: ' + (profile.class || '—');

    /* -----------------------------------------------------
       PANEL SWITCHING
    ----------------------------------------------------- */
    var navLinks = document.querySelectorAll('.dashboard-nav-link[data-panel]');
    var panels = document.querySelectorAll('.dashboard-panel[data-panel]');

    navLinks.forEach(function (link) {
      link.addEventListener('click', function () {
        var target = link.getAttribute('data-panel');

        navLinks.forEach(function (l) { l.classList.remove('active'); });
        link.classList.add('active');

        panels.forEach(function (p) {
          p.classList.toggle('active', p.getAttribute('data-panel') === target);
        });
      });
    });

    /* -----------------------------------------------------
       LOGOUT
    ----------------------------------------------------- */
    document.getElementById('logoutBtn').addEventListener('click', async function () {
      await logOut();
      window.location.href = 'student-login.html';
    });

    /* -----------------------------------------------------
       LIVE RESULTS (Firestore, doc ID = student's uid)
    ----------------------------------------------------- */
    onSnapshot(doc(db, 'results', user.uid), function (docSnap) {
      var tbody = document.getElementById('resultsTableBody');

      if (!docSnap.exists()) {
        tbody.innerHTML = '<tr><td colspan="4">No results published yet. Check back later or use the public <a href="results.html">Results page</a>.</td></tr>';
        document.getElementById('statOverallPercentage').textContent = '—';
        document.getElementById('statOverallStatus').textContent = '—';
        document.getElementById('statSubjectCount').textContent = '—';
        return;
      }

      var data = docSnap.data();
      var subjects = data.subjects || [];
      var total = subjects.reduce(function (sum, s) { return sum + (s.marks || 0); }, 0);
      var maxTotal = subjects.reduce(function (sum, s) { return sum + (s.max || 0); }, 0);
      var percentage = maxTotal > 0 ? ((total / maxTotal) * 100).toFixed(1) : '0';
      var overallPass = subjects.every(function (s) { return s.max > 0 && (s.marks / s.max) * 100 >= 33; });

      document.getElementById('statOverallPercentage').textContent = percentage + '%';
      document.getElementById('statOverallStatus').textContent = overallPass ? 'PASS' : 'FAIL';
      document.getElementById('statSubjectCount').textContent = subjects.length;

      tbody.innerHTML = subjects.map(function (s) {
        var grade = gradeFor(s.marks, s.max);
        return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.marks + '</td><td>' + s.max + '</td><td>' + grade + '</td></tr>';
      }).join('');
    }, function (err) { console.error('Results listener error:', err); });

    /* -----------------------------------------------------
       STRUCTURED PUBLISHED EXAMS (examResults)
    ----------------------------------------------------- */
    async function loadStructuredExamResults(studentUid) {
      var listEl = document.getElementById('structuredExamsList');
      if (!listEl) return;

      try {
        var q = query(
          collection(db, 'examResults'),
          where('studentUid', '==', studentUid),
          where('status', '==', 'published')
        );
        var snap = await getDocs(q);

        if (snap.empty) {
          listEl.innerHTML = '<p class="list-empty-state">No published examination results yet.</p>';
          return;
        }

        var exams = [];
        snap.forEach(function (docSnap) {
          var d = docSnap.data();
          d._id = docSnap.id;
          exams.push(d);
        });

        exams.sort(function (a, b) {
          var pa = Number(a.percentage) || 0;
          var pb = Number(b.percentage) || 0;
          if (pb !== pa) return pb - pa;
          return (b.examName || '').localeCompare(a.examName || '');
        });

        listEl.innerHTML = exams.map(function (exam) {
          var subjectsHtml = (exam.subjects || []).map(function (s) {
            return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.marks + '</td><td>' + s.max + '</td><td>' + escapeHtml(s.grade || '') + '</td></tr>';
          }).join('');

          return (
            '<div class="dashboard-card" style="margin-bottom:16px; border:1px solid var(--color-border);">' +
              '<h4 style="margin:0 0 8px;">' + escapeHtml(exam.examName || 'Exam') + '</h4>' +
              '<p style="font-size:13px; color:var(--color-text-muted); margin:0 0 12px;">' +
                escapeHtml(exam.cycle || '') + ' · ' + escapeHtml(exam.session || '') +
                ' · Total: <strong>' + (exam.total || 0) + ' / ' + (exam.maxTotal || 0) + '</strong>' +
                ' · <strong>' + (exam.percentage || 0) + '%</strong> · Grade: <strong>' + escapeHtml(exam.overallGrade || '') + '</strong>' +
              '</p>' +
              '<div class="data-table-wrapper">' +
                '<table class="data-table">' +
                  '<thead><tr><th>Subject</th><th>Marks</th><th>Max</th><th>Grade</th></tr></thead>' +
                  '<tbody>' + subjectsHtml + '</tbody>' +
                '</table>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        // Prefer structured published exam for top stats (same ecosystem as teacher)
        if (exams.length) {
          var latest = exams[0];
          var pctEl = document.getElementById('statOverallPercentage');
          var statusEl = document.getElementById('statOverallStatus');
          var subjEl = document.getElementById('statSubjectCount');
          if (pctEl && latest.percentage != null) pctEl.textContent = latest.percentage + '%';
          if (statusEl) {
            var pctN = Number(latest.percentage) || 0;
            statusEl.textContent = pctN >= 33 ? 'PASS' : 'FAIL';
          }
          if (subjEl) subjEl.textContent = String((latest.subjects || []).length || '—');
        }
      } catch (err) {
        console.error('Structured exam results error:', err);
        listEl.innerHTML = '<p class="list-empty-state" style="color:var(--color-red);">Could not load published exams.</p>';
      }
    }

    loadStructuredExamResults(user.uid);

    function gradeFor(marks, max) {
      var pct = (marks / max) * 100;
      if (pct >= 90) return 'A+';
      if (pct >= 75) return 'A';
      if (pct >= 60) return 'B';
      if (pct >= 45) return 'C';
      if (pct >= 33) return 'D';
      return 'E';
    }

    /* -----------------------------------------------------
       LIVE ATTENDANCE (Firestore, doc ID = student's uid)
    ----------------------------------------------------- */
    onSnapshot(doc(db, 'attendance', user.uid), function (docSnap) {
      var tbody = document.getElementById('attendanceTableBody');

      if (!docSnap.exists()) {
        tbody.innerHTML = '<tr><td colspan="4">Attendance records are not published yet. Please check back later.</td></tr>';
        document.getElementById('statAttendancePercent').textContent = '—';
        document.getElementById('statDaysPresent').textContent = '—';
        document.getElementById('statDaysTotal').textContent = '—';
        return;
      }

      var data = docSnap.data();
      var months = (data.months || []).filter(function (m) { return (m.present + m.absent) > 0; });
      var totalPresent = months.reduce(function (sum, m) { return sum + (m.present || 0); }, 0);
      var totalDays = months.reduce(function (sum, m) { return sum + (m.present || 0) + (m.absent || 0); }, 0);
      var overallPct = totalDays > 0 ? ((totalPresent / totalDays) * 100).toFixed(1) : '0';

      document.getElementById('statAttendancePercent').textContent = overallPct + '%';
      document.getElementById('statDaysPresent').textContent = totalPresent;
      document.getElementById('statDaysTotal').textContent = totalDays;

      if (months.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4">Attendance records are not published yet. Please check back later.</td></tr>';
        return;
      }

      tbody.innerHTML = months.map(function (m) {
        var monthTotal = (m.present || 0) + (m.absent || 0);
        var monthPct = monthTotal > 0 ? (((m.present || 0) / monthTotal) * 100).toFixed(1) : '0';
        return '<tr><td>' + escapeHtml(m.name) + '</td><td>' + m.present + '</td><td>' + m.absent + '</td><td>' + monthPct + '%</td></tr>';
      }).join('');
    }, function (err) { console.error('Attendance listener error:', err); });

    /* -----------------------------------------------------
       DAILY ATTENDANCE (from dailyAttendance collection)
    ----------------------------------------------------- */
    async function loadStudentDailyAttendance(studentUid) {
      var dailyBody = document.getElementById('dailyAttendanceTableBody');
      var dailyCard = document.getElementById('dailyAttendanceCard');
      if (!dailyBody) return;

      try {
        // Get recent daily records (last ~40 days worth)
        var q = query(collection(db, 'dailyAttendance'), orderBy('date', 'desc'));
        var snap = await getDocs(q);

        var rows = [];
        snap.forEach(function (docSnap) {
          var data = docSnap.data();
          var found = (data.students || []).find(function (st) { return st.studentUid === studentUid; });
          if (found) {
            rows.push({
              date: data.date,
              status: found.status,
              class: data.class,
              section: data.section
            });
          }
        });

        // Keep only latest 20
        rows = rows.slice(0, 20);

        if (rows.length === 0) {
          dailyBody.innerHTML = '<tr><td colspan="3">No daily attendance recorded yet.</td></tr>';
        } else {
          dailyBody.innerHTML = rows.map(function (r) {
            var badge = r.status === 'present'
              ? '<span class="status-badge green">Present</span>'
              : r.status === 'absent'
                ? '<span class="status-badge red">Absent</span>'
                : '<span class="status-badge gold">Leave</span>';
            return '<tr><td>' + escapeHtml(r.date) + '</td><td>' + badge + '</td><td>' + escapeHtml((r.class || '') + (r.section && r.section !== 'all' ? ' - ' + r.section : '')) + '</td></tr>';
          }).join('');
        }
        if (dailyCard) dailyCard.hidden = false;
      } catch (err) {
        console.error('Daily attendance load error:', err);
        dailyBody.innerHTML = '<tr><td colspan="3">Could not load daily attendance.</td></tr>';
      }
    }

    // Call it
    loadStudentDailyAttendance(user.uid);

    /* -----------------------------------------------------
       PARENT LINK REQUESTS
    ----------------------------------------------------- */
    var linkQuery = query(collection(db, 'linkRequests'), where('studentUid', '==', user.uid));
    var linkBadge = document.getElementById('linkRequestBadge');

    onSnapshot(linkQuery, function (snapshot) {
      var pending = [];
      var accepted = [];
      snapshot.forEach(function (docSnap) {
        var data = docSnap.data();
        data.id = docSnap.id;
        if (data.status === 'pending') pending.push(data);
        else if (data.status === 'accepted') accepted.push(data);
      });

      if (pending.length > 0) {
        linkBadge.textContent = pending.length;
        linkBadge.hidden = false;
      } else {
        linkBadge.hidden = true;
      }

      var pendingList = document.getElementById('linkRequestsList');
      if (pending.length === 0) {
        pendingList.innerHTML = '<p class="list-empty-state">No pending requests.</p>';
      } else {
        pendingList.innerHTML = pending.map(function (r) {
          return (
            '<div class="notice-item">' +
              '<span class="notice-item-icon">🔗</span>' +
              '<div style="flex:1;"><h4>' + escapeHtml(r.parentName || 'A parent') + ' wants to link as your parent</h4>' +
              '<p>They will be able to see your results and documents once accepted.</p></div>' +
              '<div class="btn-group">' +
                '<button class="btn btn-success btn-sm" data-link-action="accept" data-id="' + r.id + '">✓ Accept</button>' +
                '<button class="btn btn-danger btn-sm" data-link-action="reject" data-id="' + r.id + '">✕ Reject</button>' +
              '</div>' +
            '</div>'
          );
        }).join('');

        pendingList.querySelectorAll('[data-link-action]').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            btn.disabled = true;
            try {
              await respondToLinkRequest(btn.getAttribute('data-id'), btn.getAttribute('data-link-action') === 'accept', profile.class);
            } catch (err) {
              alert('Could not respond: ' + err.message);
              btn.disabled = false;
            }
          });
        });
      }

      var linkedList = document.getElementById('linkedParentsList');
      linkedList.innerHTML = accepted.length === 0
        ? '<p class="list-empty-state">No parent linked yet.</p>'
        : accepted.map(function (r) {
            return '<div class="notice-item"><span class="notice-item-icon">👪</span><div><h4>' + escapeHtml(r.parentName || 'Parent') + '</h4><p>Linked and can view your results and documents.</p></div></div>';
          }).join('');
    }, function (err) { console.error('Link requests listener error:', err); });

    /* -----------------------------------------------------
       LIVE HOMEWORK (Firestore, filtered to student's own class)
    ----------------------------------------------------- */
    if (profile.class) {
      var homeworkQuery = query(collection(db, 'homework'), where('class', '==', profile.class), orderBy('createdAt', 'desc'));
      onSnapshot(homeworkQuery, function (snapshot) {
        var homeworkList = document.getElementById('homeworkList');
        if (snapshot.empty) {
          homeworkList.innerHTML = '<p class="list-empty-state">No homework has been assigned yet. Check back soon.</p>';
          return;
        }
        homeworkList.innerHTML = snapshot.docs.map(function (docSnap) {
          var h = docSnap.data();
          var attachmentLink = h.fileURL
            ? ' • <a href="' + h.fileURL + '" target="_blank" rel="noopener">' + escapeHtml(h.fileName || 'Download attachment') + '</a>'
            : '';
          return (
            '<div class="notice-item">' +
              '<span class="notice-item-icon">📚</span>' +
              '<div><h4>' + escapeHtml(h.title) + ' — ' + escapeHtml(h.subject) + '</h4>' +
              '<p>Due ' + escapeHtml(h.dueDate) + attachmentLink + '</p>' +
              (h.description ? '<p>' + escapeHtml(h.description) + '</p>' : '') +
              '</div>' +
            '</div>'
          );
        }).join('');
      }, function (err) {
        console.error('Homework listener error:', err);
        document.getElementById('homeworkList').innerHTML =
          '<p class="list-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* -----------------------------------------------------
       LIVE DOCUMENTS LIST (Firestore)
    ----------------------------------------------------- */
    var documentsList = document.getElementById('dashboardDocumentsList');
    var docsQuery = query(
      collection(db, 'documents'),
      where('studentUid', '==', user.uid),
      orderBy('uploadedAt', 'desc')
    );

    onSnapshot(docsQuery, function (snapshot) {
      if (snapshot.empty) {
        documentsList.innerHTML = '<p class="documents-empty-state">You haven\'t uploaded any documents yet. <a href="documents.html">Upload one →</a></p>';
        return;
      }

      var html = '';
      snapshot.forEach(function (docSnap) {
        var d = docSnap.data();
        var dateStr = d.uploadedAt && d.uploadedAt.toDate
          ? d.uploadedAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : 'Just now';

        var reviewLine = d.reviewedBy && d.reviewedAt && d.reviewedAt.toDate
          ? ' • Reviewed by ' + escapeHtml(d.reviewedBy) + ' on ' + d.reviewedAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : '';
        var reasonLine = d.status === 'rejected' && d.rejectionReason
          ? '<p style="color:var(--color-red);">Reason: ' + escapeHtml(d.rejectionReason) + '</p>'
          : '';

        html +=
          '<article class="document-item">' +
            '<div class="document-item-main">' +
              '<span class="document-item-icon">📄</span>' +
              '<div>' +
                '<h4>' + escapeHtml(d.docType || 'Document') + '</h4>' +
                '<p>Uploaded on ' + dateStr + ' • ' + escapeHtml(d.fileName || '') + reviewLine + '</p>' +
                reasonLine +
              '</div>' +
            '</div>' +
            '<span class="doc-status-badge ' + (d.status || 'pending') + '">' + capitalize(d.status || 'pending') + '</span>' +
          '</article>';
      });

      documentsList.innerHTML = html;
    }, function (err) {
      documentsList.innerHTML = '<p class="documents-empty-state">Could not load documents right now. Please try again later.</p>';
      console.error('Documents listener error:', err);
    });

    /* -----------------------------------------------------
       FEEDBACK & CONTACT (modal-based 2-way conversation)
    ----------------------------------------------------- */
    wireFeedbackUI(user, profile);
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str;
    return div.innerHTML;
  }

  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

});
