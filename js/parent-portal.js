/* =========================================================
   PARENT-PORTAL.JS
   Seervi International School — SIS ERP Portal
   ========================================================= */

import { requireAuth, logOut, updateProfilePhoto, sendLinkRequest } from "./auth.js";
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

  requireAuth(['parent', 'staff'], 'student-login.html', function (user, profile) {
    authGuard.hidden = true;
    mainContent.hidden = false;
    initPortal(user, profile);
  });

  function initPortal(user, profile) {
    wireNotificationBell(user.uid);
    wireFeedbackUI(user, profile);
    document.getElementById('navName').textContent = profile.name || 'Parent';
    document.getElementById('navAvatar').textContent = (profile.name || 'P').charAt(0).toUpperCase();

    var isPreview = profile.role === 'staff';
    if (isPreview) {
      var banner = document.createElement('div');
      banner.className = 'info-note-box warning';
      banner.style.margin = '0 0 24px';
      banner.innerHTML = '<span class="info-note-icon">🔍</span><span>' +
        '<strong>Staff Preview Mode</strong> — you are viewing the Parent Portal as staff, under your own account. ' +
        'Linking a child and photo upload are disabled here to avoid affecting any real account.</span>';
      document.querySelector('.dashboard-main').prepend(banner);

      var avatarBtn = document.getElementById('avatarUploadBtn');
      if (avatarBtn) avatarBtn.hidden = true;
    }

    /* -----------------------------------------------------
       LINK REQUEST FORM
    ----------------------------------------------------- */
    var linkForm = document.getElementById('linkChildForm');
    var linkMsg = document.getElementById('linkFormMessage');
    var linkSubmitBtn = document.getElementById('linkSubmitBtn');

    if (isPreview && linkForm) {
      linkForm.querySelectorAll('input, button').forEach(function (el) { el.disabled = true; });
    }

    linkForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var studentId = document.getElementById('linkStudentId').value.trim();
      if (!studentId) return;

      linkSubmitBtn.disabled = true;
      linkSubmitBtn.querySelector('.btn-label').textContent = 'Sending...';
      linkMsg.hidden = true;

      try {
        await sendLinkRequest(user.uid, profile.name, studentId);
        linkMsg.textContent = 'Request sent! Waiting for your child to accept it.';
        linkMsg.style.color = 'var(--color-green)';
        linkMsg.hidden = false;
        linkForm.reset();
      } catch (err) {
        linkMsg.textContent = err.message;
        linkMsg.style.color = 'var(--color-red)';
        linkMsg.hidden = false;
      }

      linkSubmitBtn.disabled = false;
      linkSubmitBtn.querySelector('.btn-label').textContent = 'Send Link Request';
    });

    /* -----------------------------------------------------
       LIVE LINK STATUS + LINKED CHILD'S RESULTS
    ----------------------------------------------------- */
    var linkQuery = query(collection(db, 'linkRequests'), where('parentUid', '==', user.uid));
    var linkedStudentUid = null;
    var acceptedLinks = []; // all accepted children
    var childSelector = document.getElementById('childSelector');
    var childSelectorCard = document.getElementById('childSelectorCard');
    var childProfileCard = document.getElementById('childProfileCard');
    var childProfileContent = document.getElementById('childProfileContent');

    function setLinkedCardsVisible(visible) {
      var ids = [
        ['linkedResultsCard', 'unlinkedResultsCard'],
        ['linkedAttendanceCard', 'unlinkedAttendanceCard'],
        ['linkedHomeworkCard', 'unlinkedHomeworkCard'],
        ['linkedDocumentsCard', 'unlinkedDocumentsCard']
      ];
      ids.forEach(function (pair) {
        var linked = document.getElementById(pair[0]);
        var unlinked = document.getElementById(pair[1]);
        if (linked) linked.hidden = !visible;
        if (unlinked) unlinked.hidden = visible;
      });
      if (childProfileCard) childProfileCard.style.display = visible ? 'block' : 'none';
    }

    function buildChildProfileHtml(s) {
      var photoHtml = s.photoURL
        ? '<img src="' + s.photoURL + '" alt="Photo" style="width:80px;height:80px;border-radius:50%;object-fit:cover;border:3px solid var(--color-border);">'
        : '<div style="width:80px;height:80px;border-radius:50%;background:var(--color-border);display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:700;">' + (s.name || 'S').charAt(0).toUpperCase() + '</div>';

      return (
        '<div style="display:flex; gap:18px; align-items:center; flex-wrap:wrap;">' +
          photoHtml +
          '<div>' +
            '<h2 style="margin:0 0 6px;">' + escapeHtml(s.name || 'Student') + '</h2>' +
            '<p style="margin:0 0 4px; color:var(--color-text-muted);">SIS ID: <strong>' + escapeHtml(s.studentId || '—') + '</strong></p>' +
            '<p style="margin:0; font-size:14px;">' +
              '<strong>Class:</strong> ' + escapeHtml(s.class || '—') +
              ' &nbsp;|&nbsp; <strong>Section:</strong> ' + escapeHtml(s.section || '—') +
              ' &nbsp;|&nbsp; <strong>Roll:</strong> ' + escapeHtml(s.rollNumber || '—') +
            '</p>' +
          '</div>' +
        '</div>'
      );
    }

    async function renderChildProfile(studentUid, linkFallback) {
      if (!childProfileContent) return;
      childProfileContent.innerHTML = '<p>Loading child profile...</p>';

      // Always show something from the accepted link first (never blank)
      var fallback = {
        name: (linkFallback && (linkFallback.studentName || linkFallback.name)) || 'Student',
        studentId: (linkFallback && linkFallback.studentId) || '—',
        class: (linkFallback && (linkFallback.studentClass || linkFallback.class)) || '—',
        section: (linkFallback && linkFallback.section) || '—',
        rollNumber: (linkFallback && linkFallback.rollNumber) || '—',
        photoURL: (linkFallback && linkFallback.photoURL) || null
      };
      childProfileContent.innerHTML = buildChildProfileHtml(fallback);

      try {
        var snap = await getDoc(doc(db, 'users', studentUid));
        if (snap.exists()) {
          var s = snap.data();
          childProfileContent.innerHTML = buildChildProfileHtml({
            name: s.name || fallback.name,
            studentId: s.studentId || fallback.studentId,
            class: s.class || fallback.class,
            section: s.section || fallback.section,
            rollNumber: s.rollNumber || fallback.rollNumber,
            photoURL: s.photoURL || fallback.photoURL
          });
        }
      } catch (err) {
        // Permission denied on users/{uid} is common for parents until rules allow linked read.
        // Fallback profile from link request stays visible.
        console.warn('Child users doc not readable (using link data):', err && err.message);
      }
    }

    function activateChild(link) {
      linkedStudentUid = link.studentUid;
      setLinkedCardsVisible(true);
      renderChildProfile(link.studentUid, link);
      watchLinkedResults(link.studentUid);
      watchLinkedAttendance(link.studentUid);
      watchLinkedHomework(link.studentClass);
      watchLinkedDocuments(link.studentUid);
    }

    onSnapshot(linkQuery, function (snapshot) {
      var statusList = document.getElementById('linkStatusList');
      if (snapshot.empty) {
        statusList.innerHTML = '<p class="list-empty-state">No link requests yet.</p>';
        setLinkedCardsVisible(false);
        if (childSelectorCard) childSelectorCard.style.display = 'none';
        return;
      }

      acceptedLinks = [];
      statusList.innerHTML = snapshot.docs.map(function (docSnap) {
        var r = docSnap.data();
        r._id = docSnap.id;
        if (r.status === 'accepted') acceptedLinks.push(r);
        var badgeClass = r.status === 'accepted' ? 'green' : r.status === 'rejected' ? 'red' : 'gold';
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">🔗</span>' +
            '<div><h4>' + escapeHtml(r.studentName || 'Student') + ' (' + escapeHtml(r.studentId || '') + ')</h4>' +
            '<p><span class="status-badge ' + badgeClass + '">' + capitalize(r.status) + '</span></p></div>' +
          '</div>'
        );
      }).join('');

      if (acceptedLinks.length === 0) {
        setLinkedCardsVisible(false);
        if (childSelectorCard) childSelectorCard.style.display = 'none';
        return;
      }

      // Multi-child selector
      if (acceptedLinks.length > 1 && childSelectorCard && childSelector) {
        childSelectorCard.style.display = 'block';
        childSelector.innerHTML = acceptedLinks.map(function (l, i) {
          return '<option value="' + i + '">' + escapeHtml(l.studentName || 'Child') + ' (' + escapeHtml(l.studentId || '') + ')</option>';
        }).join('');
        childSelector.onchange = function () {
          activateChild(acceptedLinks[Number(childSelector.value)]);
        };
      } else if (childSelectorCard) {
        childSelectorCard.style.display = 'none';
      }

      // Activate first (or previously selected)
      var idx = 0;
      if (linkedStudentUid) {
        var found = acceptedLinks.findIndex(function (l) { return l.studentUid === linkedStudentUid; });
        if (found >= 0) idx = found;
      }
      if (childSelector) childSelector.value = String(idx);
      activateChild(acceptedLinks[idx]);
    }, function (err) { console.error('Link status listener error:', err); });

    function watchLinkedResults(studentUid) {
      // Legacy simple results
      onSnapshot(doc(db, 'results', studentUid), function (docSnap) {
        var tbody = document.getElementById('parentResultsTableBody');
        if (!tbody) return;
        if (!docSnap.exists()) {
          tbody.innerHTML = '<tr><td colspan="4">No legacy results published yet.</td></tr>';
          return;
        }
        var subjects = docSnap.data().subjects || [];
        tbody.innerHTML = subjects.map(function (s) {
          var pct = (s.marks / s.max) * 100;
          var grade = pct >= 90 ? 'A+' : pct >= 75 ? 'A' : pct >= 60 ? 'B' : pct >= 45 ? 'C' : pct >= 33 ? 'D' : 'E';
          return '<tr><td>' + escapeHtml(s.name) + '</td><td>' + s.marks + '</td><td>' + s.max + '</td><td>' + grade + '</td></tr>';
        }).join('');
      }, function (err) { console.error('Linked results listener error:', err); });

      // Structured published exams
      loadParentStructuredExams(studentUid);
    }

    async function loadParentStructuredExams(studentUid) {
      var listEl = document.getElementById('parentStructuredExamsList');
      if (!listEl) return;
      listEl.innerHTML = '<p class="list-empty-state">Loading published exams...</p>';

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

        // Prefer higher percentage first, then name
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
            '<div style="margin-bottom:16px; padding-bottom:16px; border-bottom:1px solid var(--color-border);">' +
              '<h4 style="margin:0 0 6px;">' + escapeHtml(exam.examName || 'Exam') + '</h4>' +
              '<p style="font-size:13px; color:var(--color-text-muted); margin:0 0 10px;">' +
                escapeHtml(exam.cycle || '') + ' · ' + escapeHtml(exam.session || '') +
                ' · <strong>' + (exam.total || 0) + '/' + (exam.maxTotal || 0) + '</strong>' +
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
      } catch (err) {
        console.error('Parent structured exams error:', err);
        listEl.innerHTML = '<p class="list-empty-state" style="color:var(--color-red);">Could not load published exams.</p>';
      }
    }

    function watchLinkedAttendance(studentUid) {
      // Monthly (legacy)
      onSnapshot(doc(db, 'attendance', studentUid), function (docSnap) {
        var tbody = document.getElementById('parentAttendanceTableBody');
        var statGrid = document.getElementById('parentAttendanceStatGrid');

        if (!docSnap.exists()) {
          tbody.innerHTML = '<tr><td colspan="4">No monthly attendance published yet.</td></tr>';
          if (statGrid) statGrid.hidden = true;
          return;
        }

        var months = (docSnap.data().months || []).filter(function (m) { return (m.present + m.absent) > 0; });
        if (months.length === 0) {
          tbody.innerHTML = '<tr><td colspan="4">No monthly attendance published yet.</td></tr>';
          if (statGrid) statGrid.hidden = true;
          return;
        }

        var totalPresent = months.reduce(function (sum, m) { return sum + (m.present || 0); }, 0);
        var totalDays = months.reduce(function (sum, m) { return sum + (m.present || 0) + (m.absent || 0); }, 0);
        var overallPct = totalDays > 0 ? ((totalPresent / totalDays) * 100).toFixed(1) : '0';

        if (statGrid) {
          statGrid.hidden = false;
          var pctEl = document.getElementById('parentStatAttendancePercent');
          var presentEl = document.getElementById('parentStatDaysPresent');
          var totalEl = document.getElementById('parentStatDaysTotal');
          if (pctEl) pctEl.textContent = overallPct + '%';
          if (presentEl) presentEl.textContent = totalPresent;
          if (totalEl) totalEl.textContent = totalDays;
        }

        tbody.innerHTML = months.map(function (m) {
          var monthTotal = (m.present || 0) + (m.absent || 0);
          var monthPct = monthTotal > 0 ? (((m.present || 0) / monthTotal) * 100).toFixed(1) : '0';
          return '<tr><td>' + escapeHtml(m.name) + '</td><td>' + m.present + '</td><td>' + m.absent + '</td><td>' + monthPct + '%</td></tr>';
        }).join('');
      }, function (err) { console.error('Linked attendance listener error:', err); });

      // Daily attendance
      loadParentDailyAttendance(studentUid);
    }

    async function loadParentDailyAttendance(studentUid) {
      var dailyBody = document.getElementById('parentDailyAttendanceTableBody');
      if (!dailyBody) return;

      try {
        var q = query(collection(db, 'dailyAttendance'), orderBy('date', 'desc'));
        var snap = await getDocs(q);

        var rows = [];
        snap.forEach(function (docSnap) {
          var data = docSnap.data();
          var found = (data.students || []).find(function (st) { return st.studentUid === studentUid; });
          if (found) {
            rows.push({ date: data.date, status: found.status });
          }
        });
        rows = rows.slice(0, 20);

        if (rows.length === 0) {
          dailyBody.innerHTML = '<tr><td colspan="2">No daily attendance recorded yet.</td></tr>';
        } else {
          dailyBody.innerHTML = rows.map(function (r) {
            var badge = r.status === 'present'
              ? '<span class="status-badge green">Present</span>'
              : r.status === 'absent'
                ? '<span class="status-badge red">Absent</span>'
                : '<span class="status-badge gold">Leave</span>';
            return '<tr><td>' + escapeHtml(r.date) + '</td><td>' + badge + '</td></tr>';
          }).join('');
        }
      } catch (err) {
        console.error('Parent daily attendance error:', err);
        dailyBody.innerHTML = '<tr><td colspan="2">Could not load daily attendance.</td></tr>';
      }
    }

    function watchLinkedHomework(studentClass) {
      var listEl = document.getElementById('parentHomeworkList');
      if (!studentClass) {
        listEl.innerHTML = '<p class="list-empty-state">Homework isn\'t available for this link yet — ask your child to re-accept the link request to enable it.</p>';
        return;
      }
      var hwQuery = query(collection(db, 'homework'), where('class', '==', studentClass), orderBy('createdAt', 'desc'));
      onSnapshot(hwQuery, function (snapshot) {
        if (snapshot.empty) {
          listEl.innerHTML = '<p class="list-empty-state">No homework assigned yet.</p>';
          return;
        }
        listEl.innerHTML = snapshot.docs.map(function (docSnap) {
          var h = docSnap.data();
          var attachmentLink = h.fileURL
            ? ' • <a href="' + h.fileURL + '" target="_blank" rel="noopener">' + escapeHtml(h.fileName || 'Download') + '</a>'
            : '';
          return (
            '<div class="notice-item">' +
              '<span class="notice-item-icon">📚</span>' +
              '<div><h4>' + escapeHtml(h.title) + ' — ' + escapeHtml(h.subject) + '</h4>' +
              '<p>Due ' + escapeHtml(h.dueDate) + attachmentLink + '</p></div>' +
            '</div>'
          );
        }).join('');
      }, function (err) { console.error('Linked homework listener error:', err); });
    }

    function watchLinkedDocuments(studentUid) {
      var docsQuery = query(
        collection(db, 'documents'),
        where('studentUid', '==', studentUid),
        orderBy('uploadedAt', 'desc')
      );
      onSnapshot(docsQuery, function (snapshot) {
        var documentsList = document.getElementById('dashboardDocumentsList');
        if (snapshot.empty) {
          documentsList.innerHTML = '<p class="documents-empty-state">Your child hasn\'t uploaded any documents yet.</p>';
          return;
        }
        documentsList.innerHTML = snapshot.docs.map(function (docSnap) {
          var d = docSnap.data();
          var dateStr = d.uploadedAt && d.uploadedAt.toDate
            ? d.uploadedAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            : 'Just now';
          var reviewLine = d.reviewedBy
            ? ' • Reviewed by ' + escapeHtml(d.reviewedBy)
            : '';
          var reasonLine = d.status === 'rejected' && d.rejectionReason
            ? '<p style="color:var(--color-red);">Reason: ' + escapeHtml(d.rejectionReason) + '</p>'
            : '';
          return (
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">📄</span>' +
                '<div><h4>' + escapeHtml(d.docType || 'Document') + '</h4>' +
                '<p>Uploaded ' + dateStr + reviewLine + ' • <a href="' + d.fileURL + '" target="_blank" rel="noopener">View File</a></p>' +
                reasonLine +
                '</div>' +
              '</div>' +
              '<span class="doc-status-badge ' + (d.status || 'pending') + '">' + capitalize(d.status || 'pending') + '</span>' +
            '</article>'
          );
        }).join('');
      }, function (err) { console.error('Linked documents listener error:', err); });
    }

    /* Profile photo */
    var navAvatar = document.getElementById('navAvatar');
    function renderAvatar(photoURL) {
      if (!photoURL) return;
      navAvatar.innerHTML = '<img src="' + photoURL + '" alt="Profile photo">';
    }
    if (profile.photoURL) renderAvatar(profile.photoURL);

    var avatarUploadBtn = document.getElementById('avatarUploadBtn');
    var avatarFileInput = document.getElementById('avatarFileInput');
    avatarUploadBtn.addEventListener('click', function () { avatarFileInput.click(); });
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

    /* Panel switching */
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

    document.getElementById('logoutBtn').addEventListener('click', async function () {
      await logOut();
      window.location.href = 'student-login.html';
    });

    /* Live appointments list */
    var appointmentsList = document.getElementById('appointmentsList');
    var apptQuery = query(
      collection(db, 'appointments'),
      where('parentUid', '==', user.uid),
      orderBy('createdAt', 'desc')
    );

    onSnapshot(apptQuery, function (snapshot) {
      if (snapshot.empty) {
        appointmentsList.innerHTML = '<p class="list-empty-state">No appointment requests yet.</p>';
        return;
      }
      var html = '';
      snapshot.forEach(function (docSnap) {
        var a = docSnap.data();
        html +=
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📅</span>' +
            '<div><h4>' + escapeHtml(a.purpose || 'Appointment') + ' — ' + escapeHtml(a.childName || '') + '</h4>' +
            '<p>Preferred: ' + escapeHtml(a.preferredDate || '—') + ' &nbsp;•&nbsp; Status: ' + capitalize(a.status || 'pending') + '</p></div>' +
          '</div>';
      });
      appointmentsList.innerHTML = html;
    }, function (err) {
      console.error(err);
      appointmentsList.innerHTML =
        '<p class="list-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' +
        escapeHtml(err.message) + '</p>';
    });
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
