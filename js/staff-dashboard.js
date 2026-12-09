/* =========================================================
   STAFF-DASHBOARD.JS
   Seervi International School — SIS ERP Portal
   ========================================================= */

import { requireAuth, logOut, updateProfilePhoto } from "./auth.js";
import { resolveRecipients, sendNotification, watchSentNotifications, getLinkedParentUids } from "./notifications.js";
import { wireFeedbackUI } from "./feedback.js";
import { db } from "./firebase-config.js";
import {
  collection,
  query,
  where,
  orderBy,
  onSnapshot,
  doc,
  updateDoc,
  deleteDoc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";

document.addEventListener('DOMContentLoaded', function () {

  var authGuard = document.getElementById('authGuard');
  var mainContent = document.getElementById('main-content');

  requireAuth(['staff', 'principal'], 'staff-login.html', function (user, profile) {
    authGuard.hidden = true;
    mainContent.hidden = false;
    initStaffDashboard(user, profile);
  });

  function initStaffDashboard(user, profile) {
    wireFeedbackUI(user, profile);
    document.getElementById('navName').textContent = profile.name || 'Staff';
    document.getElementById('navAvatar').textContent = (profile.name || 'T').charAt(0).toUpperCase();
    document.getElementById('profileName').textContent = profile.name || '—';
    document.getElementById('profileEmail').textContent = profile.email || '—';

    /* Profile photo */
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
       PANEL SWITCHING
    ----------------------------------------------------- */
    var navLinks = document.querySelectorAll('.dashboard-nav-link[data-panel]');
    var panels = document.querySelectorAll('.dashboard-panel[data-panel]');

    function switchPanel(target) {
      navLinks.forEach(function (l) { l.classList.toggle('active', l.getAttribute('data-panel') === target); });
      panels.forEach(function (p) { p.classList.toggle('active', p.getAttribute('data-panel') === target); });

      if (target === 'notify' && typeof startParentsListenerIfNeeded === 'function') startParentsListenerIfNeeded();
      if (target === 'pyq-upload' && typeof startPyqsListenerIfNeeded === 'function') startPyqsListenerIfNeeded();
      if (target === 'homework') {
        if (typeof startHomeworkListenerIfNeeded === 'function') startHomeworkListenerIfNeeded();
        if (typeof startParentsListenerIfNeeded === 'function') startParentsListenerIfNeeded(); // needed to notify linked parents
      }
      if (target === 'resources' && typeof startResourcesListenerIfNeeded === 'function') startResourcesListenerIfNeeded();
      if (target === 'blog' && typeof startBlogListenerIfNeeded === 'function') startBlogListenerIfNeeded();
      if (target === 'media' && typeof startMediaListenerIfNeeded === 'function') startMediaListenerIfNeeded();
      if (target === 'news') {
        if (typeof startNewsListenerIfNeeded === 'function') startNewsListenerIfNeeded();
        if (typeof startParentsListenerIfNeeded === 'function') startParentsListenerIfNeeded(); // needed to notify all parents
      }
    }

    navLinks.forEach(function (link) {
      link.addEventListener('click', function () { switchPanel(link.getAttribute('data-panel')); });
    });

    document.getElementById('logoutBtn').addEventListener('click', async function () {
      await logOut();
      window.location.href = 'staff-login.html';
    });

    /* =====================================================
       STUDENTS LIST — filtered by Class (required) + Section
    ===================================================== */
    var allStudents = [];
    var studentsTableBody = document.getElementById('studentsTableBody');
    var studentSearchInput = document.getElementById('studentSearchInput');
    var staffClassFilter = document.getElementById('staffClassFilter');
    var staffSectionFilter = document.getElementById('staffSectionFilter');

    var studentsQuery = query(collection(db, 'users'), where('role', '==', 'student'));

    onSnapshot(studentsQuery, function (snapshot) {
      allStudents = [];
      snapshot.forEach(function (docSnap) {
        var data = docSnap.data();
        data.uid = docSnap.id;
        allStudents.push(data);
      });
      renderStudentsTable();
      updateScopedStats();
      if (typeof populateStudentSelect === 'function') populateStudentSelect();
      if (typeof populateStudentPickerForNotify === 'function') populateStudentPickerForNotify();
      if (typeof populateAttendanceStudentSelect === 'function') populateAttendanceStudentSelect();
    }, function (err) { console.error('Students listener error:', err); });

    function getFilteredStudents() {
      var classVal = staffClassFilter.value;
      if (!classVal) return null; // no class selected yet

      var sectionVal = staffSectionFilter.value;
      var searchVal = studentSearchInput.value.trim().toLowerCase();

      return allStudents.filter(function (s) {
        var matchesClass = s.class === classVal;
        var matchesSection = sectionVal === 'all' || (s.section || '') === sectionVal;
        var matchesSearch = !searchVal ||
          (s.name || '').toLowerCase().indexOf(searchVal) !== -1 ||
          (s.studentId || '').toLowerCase().indexOf(searchVal) !== -1;
        return matchesClass && matchesSection && matchesSearch;
      });
    }

    function renderStudentsTable() {
      var filtered = getFilteredStudents();

      if (filtered === null) {
        studentsTableBody.innerHTML = '<tr><td colspan="7">Select a class above to view its students.</td></tr>';
        return;
      }

      if (filtered.length === 0) {
        studentsTableBody.innerHTML = '<tr><td colspan="7">No students found matching this filter.</td></tr>';
        return;
      }

      studentsTableBody.innerHTML = filtered.map(function (s) {
        var status = s.isDeleted === true ? 'deleted' : (s.status || 'active');
        var statusBadge = status === 'active'
          ? '<span class="status-badge green">Active</span>'
          : status === 'inactive'
            ? '<span class="status-badge gold">Inactive</span>'
            : '<span class="status-badge red">Deleted</span>';

        var actionButtons = '';
        if (status !== 'deleted') {
          actionButtons +=
            '<button class="btn btn-ghost btn-sm view-profile-btn" data-uid="' + s.uid + '">Profile</button>' +
            '<button class="btn btn-ghost btn-sm view-docs-btn" data-uid="' + s.uid + '" data-name="' + escapeHtml(s.name || '') + '">Docs</button>' +
            '<button class="btn btn-ghost btn-sm notify-student-btn" data-uid="' + s.uid + '" data-name="' + escapeHtml(s.name || '') + '">Notify</button>' +
            '<button class="btn btn-ghost btn-sm toggle-status-btn" data-uid="' + s.uid + '" data-status="' + status + '">' +
              (status === 'active' ? 'Deactivate' : 'Activate') + '</button>' +
            '<button class="btn btn-danger btn-sm soft-delete-btn" data-uid="' + s.uid + '" data-name="' + escapeHtml(s.name || '') + '">Delete</button>';
        } else {
          actionButtons = '<span style="font-size:12px;color:var(--color-text-muted);">Deleted</span>';
        }

        return (
          '<tr class="data-table-clickable-row" data-uid="' + s.uid + '">' +
            '<td>' + escapeHtml(s.name || '—') + '</td>' +
            '<td>' + escapeHtml(s.studentId || '—') + '</td>' +
            '<td>' + escapeHtml(s.class || '—') + '</td>' +
            '<td>' + escapeHtml(s.section || '—') + '</td>' +
            '<td>' + escapeHtml(s.email || '—') + '</td>' +
            '<td>' + statusBadge + '</td>' +
            '<td><div class="btn-group">' + actionButtons + '</div></td>' +
          '</tr>'
        );
      }).join('');

      // View Documents
      studentsTableBody.querySelectorAll('.view-docs-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          filterDocumentsByStudent(btn.getAttribute('data-uid'), btn.getAttribute('data-name'));
          switchPanel('documents');
        });
      });

      // Notify
      studentsTableBody.querySelectorAll('.notify-student-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          switchPanel('notify');
          document.getElementById('notifyTarget').value = 'student';
          document.getElementById('notifyTarget').dispatchEvent(new Event('change'));
          document.getElementById('notifyStudentPicker').value = btn.getAttribute('data-uid');
        });
      });

      // Activate / Deactivate
      studentsTableBody.querySelectorAll('.toggle-status-btn').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var uid = btn.getAttribute('data-uid');
          var current = btn.getAttribute('data-status');
          var newStatus = current === 'active' ? 'inactive' : 'active';
          if (!confirm('Are you sure you want to ' + (newStatus === 'active' ? 'activate' : 'deactivate') + ' this student?')) return;
          btn.disabled = true;
          try {
            await updateDoc(doc(db, 'users', uid), { status: newStatus });
          } catch (err) {
            alert('Error: ' + err.message);
            btn.disabled = false;
          }
        });
      });

      // Soft Delete
      studentsTableBody.querySelectorAll('.soft-delete-btn').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var uid = btn.getAttribute('data-uid');
          var name = btn.getAttribute('data-name');
          if (!confirm('Soft-delete account of "' + name + '"?\n\nAcademic records will be kept.')) return;
          if (!confirm('Final confirmation: Soft-delete this student?')) return;
          btn.disabled = true;
          try {
            await updateDoc(doc(db, 'users', uid), {
              status: 'inactive',
              isDeleted: true,
              deletedAt: serverTimestamp(),
              deletedBy: profile.name || user.uid
            });
          } catch (err) {
            alert('Error: ' + err.message);
            btn.disabled = false;
          }
        });
      });

      // View Profile
      studentsTableBody.querySelectorAll('.view-profile-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          openStudentProfile(btn.getAttribute('data-uid'));
        });
      });
    }


    /* =====================================================
       COMPLETE STUDENT PROFILE (Teacher view)
    ===================================================== */
    var studentProfileModal = document.getElementById('studentProfileModal');
    var studentProfileContent = document.getElementById('studentProfileContent');
    var closeStudentProfileModal = document.getElementById('closeStudentProfileModal');

    if (closeStudentProfileModal) {
      closeStudentProfileModal.addEventListener('click', function () {
        studentProfileModal.style.display = 'none';
      });
    }
    if (studentProfileModal) {
      studentProfileModal.addEventListener('click', function (e) {
        if (e.target === studentProfileModal) studentProfileModal.style.display = 'none';
      });
    }

    async function openStudentProfile(uid) {
      if (!studentProfileModal || !studentProfileContent) return;
      studentProfileModal.style.display = 'flex';
      studentProfileContent.innerHTML = '<p style="text-align:center; padding:30px;">Loading profile...</p>';

      try {
        var userSnap = await getDoc(doc(db, 'users', uid));
        if (!userSnap.exists()) {
          studentProfileContent.innerHTML = '<p>Student not found.</p>';
          return;
        }
        var s = userSnap.data();
        s.uid = uid;

        // Load recent daily attendance
        var attendanceRows = '';
        try {
          var attQ = query(collection(db, 'dailyAttendance'), orderBy('date', 'desc'));
          var attSnap = await getDocs(attQ);
          var attList = [];
          attSnap.forEach(function (d) {
            var data = d.data();
            var found = (data.students || []).find(function (st) { return st.studentUid === uid; });
            if (found) attList.push({ date: data.date, status: found.status });
          });
          attList = attList.slice(0, 10);
          if (attList.length === 0) {
            attendanceRows = '<tr><td colspan="2">No daily attendance yet.</td></tr>';
          } else {
            attendanceRows = attList.map(function (r) {
              var badge = r.status === 'present' ? '<span class="status-badge green">Present</span>'
                : r.status === 'absent' ? '<span class="status-badge red">Absent</span>'
                : '<span class="status-badge gold">Leave</span>';
              return '<tr><td>' + escapeHtml(r.date) + '</td><td>' + badge + '</td></tr>';
            }).join('');
          }
        } catch (e) {
          attendanceRows = '<tr><td colspan="2">Could not load attendance.</td></tr>';
        }

        // Load published exam results
        var examHtml = '';
        try {
          var examQ = query(collection(db, 'examResults'), where('studentUid', '==', uid), where('status', '==', 'published'));
          var examSnap = await getDocs(examQ);
          if (examSnap.empty) {
            examHtml = '<p style="color:var(--color-text-muted);">No published exam results.</p>';
          } else {
            examHtml = '';
            examSnap.forEach(function (d) {
              var ex = d.data();
              examHtml += '<div style="margin-bottom:12px; padding-bottom:12px; border-bottom:1px solid var(--color-border);">' +
                '<strong>' + escapeHtml(ex.examName || 'Exam') + '</strong> ' +
                '<span style="font-size:13px; color:var(--color-text-muted);">(' + escapeHtml(ex.cycle || '') + ' · ' + escapeHtml(ex.session || '') + ')</span><br>' +
                'Total: <strong>' + (ex.total || 0) + '/' + (ex.maxTotal || 0) + '</strong> · ' +
                '<strong>' + (ex.percentage || 0) + '%</strong> · Grade: <strong>' + escapeHtml(ex.overallGrade || '') + '</strong>' +
                '</div>';
            });
          }
        } catch (e) {
          examHtml = '<p>Could not load exam results.</p>';
        }

        // Documents count
        var docsHtml = '';
        try {
          var docsQ = query(collection(db, 'documents'), where('studentUid', '==', uid));
          var docsSnap = await getDocs(docsQ);
          docsHtml = '<p>' + docsSnap.size + ' document(s) uploaded.</p>';
        } catch (e) {
          docsHtml = '<p>—</p>';
        }

        var photoHtml = s.photoURL
          ? '<img src="' + s.photoURL + '" alt="Photo" style="width:90px; height:90px; border-radius:50%; object-fit:cover; border:3px solid var(--color-border);">'
          : '<div style="width:90px; height:90px; border-radius:50%; background:var(--color-border); display:flex; align-items:center; justify-content:center; font-size:32px; font-weight:700;">' + (s.name || 'S').charAt(0).toUpperCase() + '</div>';

        var status = s.isDeleted === true ? 'Deleted' : (s.status || 'active');
        var statusBadge = status === 'active' ? '<span class="status-badge green">Active</span>'
          : status === 'inactive' ? '<span class="status-badge gold">Inactive</span>'
          : '<span class="status-badge red">Deleted</span>';

        studentProfileContent.innerHTML =
          '<div style="display:flex; gap:20px; align-items:flex-start; margin-bottom:24px; flex-wrap:wrap;">' +
            photoHtml +
            '<div>' +
              '<h2 style="margin:0 0 6px;">' + escapeHtml(s.name || 'Student') + '</h2>' +
              '<p style="margin:0 0 4px; color:var(--color-text-muted);">SIS ID: <strong>' + escapeHtml(s.studentId || '—') + '</strong></p>' +
              '<p style="margin:0 0 4px;">' + statusBadge + '</p>' +
              '<p style="margin:0; font-size:14px;">' + escapeHtml(s.email || '') + '</p>' +
            '</div>' +
          '</div>' +

          '<div style="display:grid; grid-template-columns:1fr 1fr; gap:16px; margin-bottom:24px;">' +
            '<div class="dashboard-card" style="margin:0; padding:14px;">' +
              '<h4 style="margin:0 0 10px;">Academic Info</h4>' +
              '<p style="margin:4px 0;"><strong>Class:</strong> ' + escapeHtml(s.class || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Section:</strong> ' + escapeHtml(s.section || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Roll No:</strong> ' + escapeHtml(s.rollNumber || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Session:</strong> ' + escapeHtml(s.academicSession || '2026-27') + '</p>' +
            '</div>' +
            '<div class="dashboard-card" style="margin:0; padding:14px;">' +
              '<h4 style="margin:0 0 10px;">Personal / Parent</h4>' +
              '<p style="margin:4px 0;"><strong>Gender:</strong> ' + escapeHtml(s.gender || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>DOB:</strong> ' + escapeHtml(s.dateOfBirth || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Phone:</strong> ' + escapeHtml(s.phone || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Parent:</strong> ' + escapeHtml(s.parentName || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Parent Phone:</strong> ' + escapeHtml(s.parentPhone || '—') + '</p>' +
              '<p style="margin:4px 0;"><strong>Relation:</strong> ' + escapeHtml(s.parentRelation || '—') + '</p>' +
            '</div>' +
          '</div>' +

          '<div class="dashboard-card" style="margin-bottom:16px; padding:14px;">' +
            '<h4 style="margin:0 0 10px;">Recent Daily Attendance</h4>' +
            '<div class="data-table-wrapper"><table class="data-table"><thead><tr><th>Date</th><th>Status</th></tr></thead><tbody>' + attendanceRows + '</tbody></table></div>' +
          '</div>' +

          '<div class="dashboard-card" style="margin-bottom:16px; padding:14px;">' +
            '<h4 style="margin:0 0 10px;">Published Exam Results</h4>' + examHtml +
          '</div>' +

          '<div class="dashboard-card" style="padding:14px;">' +
            '<h4 style="margin:0 0 10px;">Documents</h4>' + docsHtml +
          '</div>';

      } catch (err) {
        console.error(err);
        studentProfileContent.innerHTML = '<p style="color:var(--color-red);">Error loading profile: ' + escapeHtml(err.message) + '</p>';
      }
    }

    function updateScopedStats() {
      var classVal = staffClassFilter.value;
      var statCountLabel = document.getElementById('statStudentCountLabel');
      var statDocsLabel = document.getElementById('statPendingDocsLabel');

      if (!classVal) {
        document.getElementById('statStudentCount').textContent = allStudents.length;
        statCountLabel.textContent = 'Total Registered Students';
        document.getElementById('statPendingDocs').textContent =
          (typeof allDocuments !== 'undefined' ? allDocuments.filter(function (d) { return d.status === 'pending'; }).length : '—');
        statDocsLabel.textContent = 'Pending Documents (School-wide)';
        return;
      }

      var filtered = getFilteredStudents() || [];
      document.getElementById('statStudentCount').textContent = filtered.length;
      statCountLabel.textContent = 'Students in ' + classVal;

      if (typeof allDocuments !== 'undefined') {
        var classUids = filtered.map(function (s) { return s.uid; });
        var pendingInClass = allDocuments.filter(function (d) {
          return d.status === 'pending' && classUids.indexOf(d.studentUid) !== -1;
        }).length;
        document.getElementById('statPendingDocs').textContent = pendingInClass;
      }
      statDocsLabel.textContent = 'Pending Documents in ' + classVal;
    }

    staffClassFilter.addEventListener('change', function () {
      renderStudentsTable();
      updateScopedStats();
    });
    staffSectionFilter.addEventListener('change', function () {
      renderStudentsTable();
      updateScopedStats();
    });
    studentSearchInput.addEventListener('input', function () {
      renderStudentsTable();
      updateScopedStats();
    });

    /* =====================================================
       DOCUMENTS — VERIFY / REJECT
    ===================================================== */
    var allDocuments = [];
    var staffDocumentsList = document.getElementById('staffDocumentsList');
    var documentsPanelTitle = document.getElementById('documentsPanelTitle');
    var documentsPanelSub = document.getElementById('documentsPanelSub');
    var clearStudentFilterBtn = document.getElementById('clearStudentFilterBtn');
    var currentStudentFilter = null; // { uid, name }

    var documentsQuery = query(collection(db, 'documents'), orderBy('uploadedAt', 'desc'));

    onSnapshot(documentsQuery, function (snapshot) {
      allDocuments = [];
      snapshot.forEach(function (docSnap) {
        var data = docSnap.data();
        data.id = docSnap.id;
        allDocuments.push(data);
      });
      updateScopedStats();
      renderDocumentsList();
    }, function (err) { console.error('Documents listener error:', err); });

    function filterDocumentsByStudent(uid, name) {
      currentStudentFilter = { uid: uid, name: name };
      documentsPanelTitle.textContent = 'Documents — ' + name;
      documentsPanelSub.textContent = 'Reviewing submissions from this student only.';
      clearStudentFilterBtn.hidden = false;
      renderDocumentsList();
    }

    clearStudentFilterBtn.addEventListener('click', function () {
      currentStudentFilter = null;
      documentsPanelTitle.textContent = 'Verify Documents';
      documentsPanelSub.textContent = 'Review submissions and mark them Verified or Rejected.';
      clearStudentFilterBtn.hidden = true;
      renderDocumentsList();
    });

    function renderDocumentsList() {
      var list = currentStudentFilter
        ? allDocuments.filter(function (d) { return d.studentUid === currentStudentFilter.uid; })
        : allDocuments;

      if (list.length === 0) {
        staffDocumentsList.innerHTML = '<p class="documents-empty-state">No documents to show.</p>';
        return;
      }

      staffDocumentsList.innerHTML = list.map(function (d) {
        var dateStr = d.uploadedAt && d.uploadedAt.toDate
          ? d.uploadedAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : 'Just now';

        var actions = d.status === 'pending'
          ? '<div class="btn-group">' +
              '<button class="btn btn-success btn-sm" data-action="verify" data-id="' + d.id + '">✓ Verify</button>' +
              '<button class="btn btn-danger btn-sm" data-action="reject" data-id="' + d.id + '">✕ Reject</button>' +
            '</div>'
          : '<span class="doc-status-badge ' + d.status + '">' + capitalize(d.status) + '</span>';

        var reviewLine = d.reviewedBy && d.reviewedAt && d.reviewedAt.toDate
          ? ' • Reviewed by ' + escapeHtml(d.reviewedBy) + ' on ' + d.reviewedAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : '';
        var reasonLine = d.status === 'rejected' && d.rejectionReason
          ? '<p style="color:var(--color-red);">Reason: ' + escapeHtml(d.rejectionReason) + '</p>'
          : '';

        return (
          '<article class="document-item">' +
            '<div class="document-item-main">' +
              '<span class="document-item-icon">📄</span>' +
              '<div>' +
                '<h4>' + escapeHtml(d.docType || 'Document') + ' — ' + escapeHtml(d.studentName || 'Unknown') + '</h4>' +
                '<p>Uploaded ' + dateStr + ' • SIS ID: ' + escapeHtml(d.studentId || '—') + reviewLine + ' • ' +
                '<a href="' + d.fileURL + '" target="_blank" rel="noopener">View File</a></p>' +
                reasonLine +
              '</div>' +
            '</div>' +
            actions +
          '</article>'
        );
      }).join('');

      staffDocumentsList.querySelectorAll('[data-action]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-id');
          var action = btn.getAttribute('data-action');
          var newStatus = action === 'verify' ? 'verified' : 'rejected';

          var rejectionReason = null;
          if (action === 'reject') {
            rejectionReason = prompt('Please enter a reason for rejecting this document (shown to the student/parent):');
            if (rejectionReason === null) return; // staff cancelled the prompt
            if (!rejectionReason.trim()) {
              alert('A rejection reason is required.');
              return;
            }
          }

          btn.disabled = true;
          try {
            await updateDoc(doc(db, 'documents', id), {
              status: newStatus,
              reviewedBy: profile.name,
              reviewedAt: serverTimestamp(),
              rejectionReason: action === 'reject' ? rejectionReason.trim() : null
            });

            // Parent Transparency: notify the student + their linked parent(s)
            try {
              var reviewedDoc = allDocuments.find(function (dd) { return dd.id === id; });
              if (reviewedDoc && reviewedDoc.studentUid) {
                var docLinkedParents = await getLinkedParentUids(reviewedDoc.studentUid);
                await sendNotification({
                  senderUid: user.uid,
                  senderName: profile.name,
                  targetType: 'student',
                  targetLabel: reviewedDoc.studentName || 'Student',
                  recipientUids: [reviewedDoc.studentUid].concat(docLinkedParents),
                  title: action === 'verify' ? 'Document Verified' : 'Document Rejected',
                  message: (reviewedDoc.docType || 'Your document') + (action === 'reject' ? ' — Reason: ' + rejectionReason.trim() : ' has been verified.')
                });
              }
            } catch (notifyErr) {
              console.error('Could not send document review notification:', notifyErr);
            }

          } catch (err) {
            alert('Could not update status: ' + err.message);
            btn.disabled = false;
          }
        });
      });
    }

    /* =====================================================
       EXAMS & RESULTS (Structured)
    ===================================================== */
    var examSession = document.getElementById('examSession');
    var examCycle = document.getElementById('examCycle');
    var examName = document.getElementById('examName');
    var examClass = document.getElementById('examClass');
    var examSection = document.getElementById('examSection');
    var examSubjectsList = document.getElementById('examSubjectsList');
    var examAddSubjectBtn = document.getElementById('examAddSubjectBtn');
    var examLoadStudentsBtn = document.getElementById('examLoadStudentsBtn');
    var examMarksCard = document.getElementById('examMarksCard');
    var examMarksTableHead = document.getElementById('examMarksTableHead');
    var examMarksTableBody = document.getElementById('examMarksTableBody');
    var examStudentCountLabel = document.getElementById('examStudentCountLabel');
    var examSaveDraftBtn = document.getElementById('examSaveDraftBtn');
    var examPublishBtn = document.getElementById('examPublishBtn');
    var examSaveMsg = document.getElementById('examSaveMsg');

    var currentExamSubjects = [
      { name: 'English', max: 100 },
      { name: 'Hindi', max: 100 },
      { name: 'Mathematics', max: 100 },
      { name: 'Science', max: 100 },
      { name: 'Social Science', max: 100 }
    ];
    var currentExamStudents = []; // {uid, studentId, name, rollNumber, marks: {subjectName: number}}

    function renderSubjectInputs() {
      if (!examSubjectsList) return;
      examSubjectsList.innerHTML = currentExamSubjects.map(function (sub, idx) {
        return (
          '<div style="display:flex; gap:10px; margin-bottom:8px; align-items:center;">' +
            '<input type="text" class="exam-sub-name" data-idx="' + idx + '" value="' + escapeHtml(sub.name) + '" placeholder="Subject name" style="flex:1; padding:6px 10px; border:2px solid var(--color-border); border-radius:6px;">' +
            '<input type="number" class="exam-sub-max" data-idx="' + idx + '" value="' + sub.max + '" min="1" placeholder="Max" style="width:90px; padding:6px 10px; border:2px solid var(--color-border); border-radius:6px;">' +
            '<button type="button" class="btn btn-ghost btn-sm exam-sub-remove" data-idx="' + idx + '">✕</button>' +
          '</div>'
        );
      }).join('');

      examSubjectsList.querySelectorAll('.exam-sub-name').forEach(function (inp) {
        inp.addEventListener('change', function () {
          currentExamSubjects[parseInt(inp.getAttribute('data-idx'), 10)].name = inp.value.trim();
        });
      });
      examSubjectsList.querySelectorAll('.exam-sub-max').forEach(function (inp) {
        inp.addEventListener('change', function () {
          currentExamSubjects[parseInt(inp.getAttribute('data-idx'), 10)].max = Number(inp.value) || 100;
        });
      });
      examSubjectsList.querySelectorAll('.exam-sub-remove').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var idx = parseInt(btn.getAttribute('data-idx'), 10);
          currentExamSubjects.splice(idx, 1);
          renderSubjectInputs();
        });
      });
    }
    renderSubjectInputs();

    if (examAddSubjectBtn) {
      examAddSubjectBtn.addEventListener('click', function () {
        currentExamSubjects.push({ name: '', max: 100 });
        renderSubjectInputs();
      });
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

    if (examLoadStudentsBtn) {
      examLoadStudentsBtn.addEventListener('click', function () {
        if (!examName.value.trim()) { alert('Please enter Examination Name'); return; }
        if (!examClass.value) { alert('Please select Class'); return; }
        if (currentExamSubjects.length === 0) { alert('Add at least one subject'); return; }

        // Sync subjects from inputs
        currentExamSubjects = [];
        examSubjectsList.querySelectorAll('.exam-sub-name').forEach(function (inp, i) {
          var maxInp = examSubjectsList.querySelector('.exam-sub-max[data-idx="' + inp.getAttribute('data-idx') + '"]');
          var name = inp.value.trim();
          if (name) currentExamSubjects.push({ name: name, max: Number(maxInp && maxInp.value) || 100 });
        });
        if (currentExamSubjects.length === 0) { alert('Add at least one subject'); return; }

        var classVal = examClass.value;
        var sectionVal = examSection.value;
        var list = allStudents.filter(function (s) {
          if (s.class !== classVal) return false;
          if (sectionVal !== 'all' && (s.section || '') !== sectionVal) return false;
          if (s.isDeleted === true) return false;
          return true;
        }).sort(function (a, b) { return (a.name || '').localeCompare(b.name || ''); });

        currentExamStudents = list.map(function (s) {
          return {
            uid: s.uid,
            studentId: s.studentId || '',
            name: s.name || 'Unnamed',
            rollNumber: s.rollNumber || '',
            marks: {}
          };
        });

        if (currentExamStudents.length === 0) {
          alert('No students found for this class/section');
          return;
        }

        // Build table header
        var headHtml = '<tr><th>Student</th><th>SIS ID</th>';
        currentExamSubjects.forEach(function (sub) {
          headHtml += '<th>' + escapeHtml(sub.name) + '<br><small>(Max ' + sub.max + ')</small></th>';
        });
        headHtml += '<th>Total</th><th>%</th></tr>';
        examMarksTableHead.innerHTML = headHtml;

        // Build rows
        examMarksTableBody.innerHTML = currentExamStudents.map(function (s, idx) {
          var cells = currentExamSubjects.map(function (sub) {
            return '<td><input type="number" min="0" max="' + sub.max + '" class="exam-mark-input" data-idx="' + idx + '" data-subject="' + escapeHtml(sub.name) + '" value="" style="width:70px; padding:4px 6px; border:2px solid var(--color-border); border-radius:6px;"></td>';
          }).join('');
          return (
            '<tr data-idx="' + idx + '">' +
              '<td>' + escapeHtml(s.name) + '</td>' +
              '<td>' + escapeHtml(s.studentId) + '</td>' +
              cells +
              '<td class="exam-total-cell">—</td>' +
              '<td class="exam-pct-cell">—</td>' +
            '</tr>'
          );
        }).join('');

        examStudentCountLabel.textContent = '(' + currentExamStudents.length + ' students)';
        examMarksCard.style.display = 'block';
        examSaveMsg.textContent = '';

        // Live total calculation
        examMarksTableBody.querySelectorAll('.exam-mark-input').forEach(function (inp) {
          inp.addEventListener('input', function () {
            var idx = parseInt(inp.getAttribute('data-idx'), 10);
            var subject = inp.getAttribute('data-subject');
            var val = Number(inp.value);
            if (isNaN(val)) val = 0;
            currentExamStudents[idx].marks[subject] = val;

            var total = 0, maxTotal = 0;
            currentExamSubjects.forEach(function (sub) {
              maxTotal += sub.max;
              total += (currentExamStudents[idx].marks[sub.name] || 0);
            });
            var pct = maxTotal > 0 ? ((total / maxTotal) * 100).toFixed(1) : '0';
            var row = examMarksTableBody.querySelector('tr[data-idx="' + idx + '"]');
            if (row) {
              row.querySelector('.exam-total-cell').textContent = total + ' / ' + maxTotal;
              row.querySelector('.exam-pct-cell').textContent = pct + '%';
            }
          });
        });
      });
    }

    async function saveExamResults(status) {
      if (currentExamStudents.length === 0) {
        alert('Load students first');
        return;
      }
      if (!examName.value.trim() || !examClass.value) {
        alert('Exam name and class are required');
        return;
      }

      examSaveDraftBtn.disabled = true;
      examPublishBtn.disabled = true;
      examSaveMsg.textContent = 'Saving...';
      examSaveMsg.style.color = '';

      var session = examSession.value;
      var cycle = examCycle.value;
      var name = examName.value.trim();
      var classVal = examClass.value;
      var sectionVal = examSection.value;

      // Create / update examination document
      var examId = (session + '_' + cycle + '_' + name + '_' + classVal + '_' + sectionVal)
        .replace(/\s+/g, '-')
        .replace(/[^a-zA-Z0-9\-_]/g, '');

      var examDoc = {
        session: session,
        cycle: cycle,
        name: name,
        class: classVal,
        section: sectionVal,
        subjects: currentExamSubjects,
        status: status,
        createdBy: user.uid,
        createdByName: profile.name || 'Staff',
        updatedAt: serverTimestamp()
      };
      if (status === 'published') {
        examDoc.publishedAt = serverTimestamp();
        examDoc.publishedBy = profile.name || user.uid;
      }

      try {
        await setDoc(doc(db, 'examinations', examId), examDoc, { merge: true });

        // Save each student's result
        var batchPromises = currentExamStudents.map(function (s) {
          var subjectsArr = currentExamSubjects.map(function (sub) {
            var marks = s.marks[sub.name] || 0;
            return {
              name: sub.name,
              marks: marks,
              max: sub.max,
              grade: gradeFor(marks, sub.max)
            };
          });
          var total = subjectsArr.reduce(function (sum, x) { return sum + x.marks; }, 0);
          var maxTotal = subjectsArr.reduce(function (sum, x) { return sum + x.max; }, 0);
          var percentage = maxTotal > 0 ? Number(((total / maxTotal) * 100).toFixed(1)) : 0;

          var resultId = examId + '_' + s.uid;
          var resultDoc = {
            examId: examId,
            session: session,
            cycle: cycle,
            examName: name,
            class: classVal,
            section: sectionVal,
            studentUid: s.uid,
            studentId: s.studentId,
            studentName: s.name,
            rollNumber: s.rollNumber,
            subjects: subjectsArr,
            total: total,
            maxTotal: maxTotal,
            percentage: percentage,
            overallGrade: gradeFor(total, maxTotal),
            status: status,
            updatedAt: serverTimestamp()
          };
          if (status === 'published') {
            resultDoc.publishedAt = serverTimestamp();
          }
          return setDoc(doc(db, 'examResults', resultId), resultDoc, { merge: true });
        });

        await Promise.all(batchPromises);

        if (status === 'published') {
          try {
            startParentsListenerIfNeeded();
            var examUids = resolveRecipients('class', classVal, allStudents, allParents || []);
            var examParents = resolveRecipients('allParents', null, allStudents, allParents || []);
            examUids = examUids.concat(examParents).filter(function (v, i, a) { return a.indexOf(v) === i; });
            if (examUids.length) {
              await sendNotification({
                senderUid: user.uid,
                senderName: profile.name || 'Staff',
                targetType: 'class',
                targetLabel: classVal,
                recipientUids: examUids,
                title: 'Results Published: ' + name,
                message: name + ' (' + cycle + ') results for ' + classVal + ' are now available.'
              });
            }
          } catch (ne) { console.warn('Exam notify failed', ne); }
        }

        examSaveMsg.textContent = status === 'published'
          ? 'Results published successfully! Students & parents can now see them.'
          : 'Draft saved. You can come back and publish later.';
        examSaveMsg.style.color = 'var(--color-green)';
      } catch (err) {
        console.error(err);
        examSaveMsg.textContent = 'Error: ' + err.message;
        examSaveMsg.style.color = 'var(--color-red)';
      }

      examSaveDraftBtn.disabled = false;
      examPublishBtn.disabled = false;
    }

    if (examSaveDraftBtn) {
      examSaveDraftBtn.addEventListener('click', function () { saveExamResults('draft'); });
    }
    if (examPublishBtn) {
      examPublishBtn.addEventListener('click', function () {
        if (!confirm('Publish these results? Students and parents will be able to see them.')) return;
        saveExamResults('published');
      });
    }

    /* =====================================================
       DAILY ATTENDANCE (Teacher-friendly)
    ===================================================== */
    var attClass = document.getElementById('attClass');
    var attSection = document.getElementById('attSection');
    var attDate = document.getElementById('attDate');
    var attLoadBtn = document.getElementById('attLoadBtn');
    var attStudentList = document.getElementById('attStudentList');
    var attListCard = document.getElementById('attListCard');
    var attQuickActions = document.getElementById('attQuickActions');
    var attSaveBtn = document.getElementById('attSaveBtn');
    var attSaveMsg = document.getElementById('attSaveMsg');
    var attSummaryCard = document.getElementById('attSummaryCard');
    var attSummaryContent = document.getElementById('attSummaryContent');
    var attStudentCount = document.getElementById('attStudentCount');

    // Default date = today
    if (attDate) {
      var today = new Date();
      attDate.value = today.toISOString().slice(0, 10);
    }

    var currentAttendanceStudents = []; // {uid, studentId, name, status}

    function getAttendanceStudents() {
      var classVal = attClass.value;
      var sectionVal = attSection.value;
      if (!classVal) return [];

      return allStudents.filter(function (s) {
        if (s.class !== classVal) return false;
        if (sectionVal !== 'all' && (s.section || '') !== sectionVal) return false;
        // hide soft-deleted
        if (s.isDeleted === true) return false;
        return true;
      }).sort(function (a, b) {
        return (a.name || '').localeCompare(b.name || '');
      });
    }

    function renderAttendanceList(existingMap) {
      var students = getAttendanceStudents();
      currentAttendanceStudents = students.map(function (s) {
        var status = (existingMap && existingMap[s.uid]) ? existingMap[s.uid] : 'present';
        return {
          uid: s.uid,
          studentId: s.studentId || '',
          name: s.name || 'Unnamed',
          status: status
        };
      });

      if (currentAttendanceStudents.length === 0) {
        attStudentList.innerHTML = '<p class="documents-empty-state">No students found for this class/section.</p>';
        attStudentCount.textContent = '';
        attListCard.style.display = 'block';
        attQuickActions.style.display = 'none';
        return;
      }

      attStudentCount.textContent = '(' + currentAttendanceStudents.length + ' students)';
      attQuickActions.style.display = 'flex';

      attStudentList.innerHTML = currentAttendanceStudents.map(function (s, idx) {
        return (
          '<div class="att-row" data-idx="' + idx + '" style="display:flex; align-items:center; justify-content:space-between; padding:10px 12px; border-bottom:1px solid var(--color-border); gap:12px;">' +
            '<div style="flex:1; min-width:0;">' +
              '<div style="font-weight:600;">' + escapeHtml(s.name) + '</div>' +
              '<div style="font-size:12px; color:var(--color-text-muted);">' + escapeHtml(s.studentId || 'No SIS ID') + '</div>' +
            '</div>' +
            '<div class="btn-group" style="flex-shrink:0;">' +
              '<button type="button" class="btn btn-sm att-status-btn ' + (s.status === 'present' ? 'btn-success' : 'btn-ghost') + '" data-status="present">Present</button>' +
              '<button type="button" class="btn btn-sm att-status-btn ' + (s.status === 'absent' ? 'btn-danger' : 'btn-ghost') + '" data-status="absent">Absent</button>' +
              '<button type="button" class="btn btn-sm att-status-btn ' + (s.status === 'leave' ? 'btn-primary' : 'btn-ghost') + '" data-status="leave">Leave</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      // Status button clicks
      attStudentList.querySelectorAll('.att-row').forEach(function (row) {
        var idx = parseInt(row.getAttribute('data-idx'), 10);
        row.querySelectorAll('.att-status-btn').forEach(function (btn) {
          btn.addEventListener('click', function () {
            var status = btn.getAttribute('data-status');
            currentAttendanceStudents[idx].status = status;
            // update button styles in this row
            row.querySelectorAll('.att-status-btn').forEach(function (b) {
              b.classList.remove('btn-success', 'btn-danger', 'btn-primary');
              b.classList.add('btn-ghost');
            });
            if (status === 'present') btn.classList.remove('btn-ghost'), btn.classList.add('btn-success');
            if (status === 'absent') btn.classList.remove('btn-ghost'), btn.classList.add('btn-danger');
            if (status === 'leave') btn.classList.remove('btn-ghost'), btn.classList.add('btn-primary');
          });
        });
      });

      attListCard.style.display = 'block';
      attSummaryCard.style.display = 'none';
      attSaveMsg.textContent = '';
    }

    attLoadBtn.addEventListener('click', async function () {
      if (!attClass.value) {
        alert('Please select a class');
        return;
      }
      if (!attDate.value) {
        alert('Please select a date');
        return;
      }

      attLoadBtn.disabled = true;
      attLoadBtn.textContent = 'Loading...';

      // Check if attendance already exists for this class+section+date
      var existingMap = {};
      try {
        var q = query(
          collection(db, 'dailyAttendance'),
          where('class', '==', attClass.value),
          where('date', '==', attDate.value)
        );
        var snap = await getDocs(q);
        snap.forEach(function (docSnap) {
          var data = docSnap.data();
          // match section
          if (attSection.value === 'all' || data.section === attSection.value || (attSection.value !== 'all' && data.section === attSection.value)) {
            (data.students || []).forEach(function (st) {
              existingMap[st.studentUid] = st.status;
            });
          }
        });
      } catch (err) {
        console.warn('Could not load existing attendance:', err);
      }

      renderAttendanceList(existingMap);
      attLoadBtn.disabled = false;
      attLoadBtn.textContent = 'Load Students';
    });

    // Mark all present / absent
    document.getElementById('attMarkAllPresent').addEventListener('click', function () {
      currentAttendanceStudents.forEach(function (s) { s.status = 'present'; });
      renderAttendanceList(currentAttendanceStudents.reduce(function (m, s) { m[s.uid] = s.status; return m; }, {}));
    });
    document.getElementById('attMarkAllAbsent').addEventListener('click', function () {
      currentAttendanceStudents.forEach(function (s) { s.status = 'absent'; });
      renderAttendanceList(currentAttendanceStudents.reduce(function (m, s) { m[s.uid] = s.status; return m; }, {}));
    });

    // Save
    attSaveBtn.addEventListener('click', async function () {
      if (currentAttendanceStudents.length === 0) {
        alert('No students to save');
        return;
      }
      if (!attClass.value || !attDate.value) {
        alert('Class and Date are required');
        return;
      }

      attSaveBtn.disabled = true;
      attSaveBtn.querySelector('.btn-label').textContent = 'Saving...';
      attSaveMsg.textContent = '';

      var present = 0, absent = 0, leave = 0;
      var studentsPayload = currentAttendanceStudents.map(function (s) {
        if (s.status === 'present') present++;
        else if (s.status === 'absent') absent++;
        else if (s.status === 'leave') leave++;
        return {
          studentUid: s.uid,
          studentId: s.studentId,
          name: s.name,
          status: s.status
        };
      });

      var payload = {
        session: '2026-27',
        class: attClass.value,
        section: attSection.value === 'all' ? 'all' : attSection.value,
        date: attDate.value,
        markedBy: user.uid,
        markedByName: profile.name || 'Staff',
        updatedAt: serverTimestamp(),
        students: studentsPayload,
        summary: {
          total: currentAttendanceStudents.length,
          present: present,
          absent: absent,
          leave: leave
        }
      };

      try {
        // Use a deterministic doc id so we can overwrite/edit same day
        var docId = (attClass.value + '_' + (attSection.value || 'all') + '_' + attDate.value).replace(/\s+/g, '-');
        await setDoc(doc(db, 'dailyAttendance', docId), payload);

        // Show summary
        var absentNames = currentAttendanceStudents.filter(function (s) { return s.status === 'absent'; }).map(function (s) { return s.name; });
        var leaveNames = currentAttendanceStudents.filter(function (s) { return s.status === 'leave'; }).map(function (s) { return s.name; });
        var pct = currentAttendanceStudents.length > 0 ? ((present / currentAttendanceStudents.length) * 100).toFixed(1) : '0';

        attSummaryContent.innerHTML =
          '<div class="stat-grid" style="margin-bottom:16px;">' +
            '<div class="stat-card"><div class="stat-card-value">' + present + '</div><div class="stat-card-label">Present</div></div>' +
            '<div class="stat-card"><div class="stat-card-value">' + absent + '</div><div class="stat-card-label">Absent</div></div>' +
            '<div class="stat-card"><div class="stat-card-value">' + leave + '</div><div class="stat-card-label">On Leave</div></div>' +
            '<div class="stat-card"><div class="stat-card-value">' + pct + '%</div><div class="stat-card-label">Attendance %</div></div>' +
          '</div>' +
          (absentNames.length ? '<p><strong>Absent:</strong> ' + escapeHtml(absentNames.join(', ')) + '</p>' : '<p><strong>Absent:</strong> None</p>') +
          (leaveNames.length ? '<p><strong>On Leave:</strong> ' + escapeHtml(leaveNames.join(', ')) + '</p>' : '<p><strong>On Leave:</strong> None</p>');

        attSummaryCard.style.display = 'block';
        attSaveMsg.textContent = 'Saved successfully!';
        attSaveMsg.style.color = 'var(--color-green)';

        try {
          startParentsListenerIfNeeded();
          var attUids = resolveRecipients('class', attClass.value, allStudents, allParents || []);
          var attParents = resolveRecipients('allParents', null, allStudents, allParents || []);
          attUids = attUids.concat(attParents).filter(function (v, i, a) { return a.indexOf(v) === i; });
          if (attUids.length) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name || 'Staff',
              targetType: 'class',
              targetLabel: attClass.value,
              recipientUids: attUids,
              title: 'Attendance marked for ' + attClass.value,
              message: 'Attendance for ' + attClass.value + ' on ' + attDate.value + ' has been saved. Present: ' + present + ', Absent: ' + absent + ', Leave: ' + leave + '.'
            });
          }
        } catch (ne) { console.warn('Attendance notify failed', ne); }
      } catch (err) {
        console.error(err);
        attSaveMsg.textContent = 'Error: ' + err.message;
        attSaveMsg.style.color = 'var(--color-red)';
      }

      attSaveBtn.disabled = false;
      attSaveBtn.querySelector('.btn-label').textContent = 'Save Attendance';
    });

    /* =====================================================
       PYQ UPLOAD
    ===================================================== */
    var pyqDropzone = document.getElementById('pyqDropzone');
    var pyqFileInput = document.getElementById('pyqFileInput');
    var pyqSelectedFile = document.getElementById('pyqSelectedFile');
    var pyqFileName = document.getElementById('pyqFileName');
    var pyqFileRemove = document.getElementById('pyqFileRemove');
    var pyqUploadForm = document.getElementById('pyqUploadForm');
    var pyqProgressWrapper = document.getElementById('pyqProgressWrapper');
    var pyqProgressFill = document.getElementById('pyqProgressFill');
    var pyqProgressLabel = document.getElementById('pyqProgressLabel');
    var pyqUploadSubmitBtn = document.getElementById('pyqUploadSubmitBtn');

    pyqDropzone.addEventListener('click', function () { pyqFileInput.click(); });
    pyqDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pyqFileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      pyqDropzone.addEventListener(evt, function (e) { e.preventDefault(); pyqDropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      pyqDropzone.addEventListener(evt, function (e) { e.preventDefault(); pyqDropzone.classList.remove('dragover'); });
    });
    pyqDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { pyqFileInput.files = files; showPyqFile(files[0]); }
    });
    pyqFileInput.addEventListener('change', function () {
      if (pyqFileInput.files && pyqFileInput.files.length) showPyqFile(pyqFileInput.files[0]);
    });
    function showPyqFile(file) {
      pyqFileName.textContent = file.name;
      pyqSelectedFile.hidden = false;
    }
    pyqFileRemove.addEventListener('click', function () {
      pyqFileInput.value = '';
      pyqSelectedFile.hidden = true;
    });

    pyqUploadForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var file = pyqFileInput.files && pyqFileInput.files[0];
      var title = document.getElementById('pyqUploadTitle').value.trim();
      var classVal = document.getElementById('pyqUploadClass').value;
      var subjectVal = document.getElementById('pyqUploadSubject').value;

      if (!file || !title || !classVal || !subjectVal) {
        alert('Please fill in all fields and choose a file.');
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        alert('File is too large. Maximum size is 20 MB.');
        return;
      }

      pyqUploadSubmitBtn.disabled = true;
      pyqUploadSubmitBtn.querySelector('.btn-label').textContent = 'Uploading...';
      pyqProgressWrapper.hidden = false;

      try {
        var result = await window.uploadFileToCloudinary(file, function (pct) {
          pyqProgressFill.style.width = pct + '%';
          pyqProgressLabel.textContent = 'Uploading... ' + pct + '%';
        });

        await addDoc(collection(db, 'pyqs'), {
          title: title,
          class: classVal,
          subject: subjectVal,
          fileName: file.name,
          fileURL: result.secureUrl,
          uploadedByUid: user.uid,
          uploadedByName: profile.name,
          uploadedAt: serverTimestamp()
        });

        try {
          startParentsListenerIfNeeded();
          var pyqUids = resolveRecipients('class', classVal, allStudents, allParents || []);
          var pyqParents = resolveRecipients('allParents', null, allStudents, allParents || []);
          pyqUids = pyqUids.concat(pyqParents).filter(function (v, i, a) { return a.indexOf(v) === i; });
          if (pyqUids.length) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name || 'Staff',
              targetType: 'class',
              targetLabel: classVal,
              recipientUids: pyqUids,
              title: 'New PYQ uploaded',
              message: title + ' (' + subjectVal + ') for ' + classVal + ' is now available.'
            });
          }
        } catch (ne) { console.warn('PYQ notify failed', ne); }

        pyqUploadForm.reset();
        pyqFileInput.value = '';
        pyqSelectedFile.hidden = true;
        pyqProgressWrapper.hidden = true;
        alert('PYQ uploaded successfully!');

      } catch (err) {
        console.error(err);
        alert('Upload failed: ' + err.message);
        pyqProgressWrapper.hidden = true;
      }

      pyqUploadSubmitBtn.disabled = false;
      pyqUploadSubmitBtn.querySelector('.btn-label').textContent = 'Upload PYQ';
    });

    /* Recently uploaded PYQs list */
    var recentPyqsList = document.getElementById('recentPyqsList');
    var pyqsListenerStarted = false;

    function startPyqsListenerIfNeeded() {
      if (pyqsListenerStarted) return;
      pyqsListenerStarted = true;
      var pyqsQuery = query(collection(db, 'pyqs'), orderBy('uploadedAt', 'desc'));
      onSnapshot(pyqsQuery, function (snapshot) {
        if (snapshot.empty) {
          recentPyqsList.innerHTML = '<p class="documents-empty-state">No PYQs uploaded yet.</p>';
          return;
        }
        var html = '';
        snapshot.forEach(function (docSnap) {
          var p = docSnap.data();
          html +=
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">📝</span>' +
                '<div><h4>' + escapeHtml(p.title || 'Untitled') + '</h4>' +
                '<p>' + escapeHtml(p.class || '') + ' • ' + escapeHtml(p.subject || '') + '</p></div>' +
              '</div>' +
              '<a href="' + p.fileURL + '" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">View</a>' +
            '</article>';
        });
        recentPyqsList.innerHTML = html;
      });
    }

    /* =====================================================
       HOMEWORK MANAGEMENT
    ===================================================== */
    var homeworkForm = document.getElementById('homeworkForm');
    var homeworkDropzone = document.getElementById('homeworkDropzone');
    var homeworkFileInput = document.getElementById('homeworkFileInput');
    var homeworkSelectedFile = document.getElementById('homeworkSelectedFile');
    var homeworkFileName = document.getElementById('homeworkFileName');
    var homeworkFileRemove = document.getElementById('homeworkFileRemove');
    var homeworkProgressWrapper = document.getElementById('homeworkProgressWrapper');
    var homeworkProgressFill = document.getElementById('homeworkProgressFill');
    var homeworkProgressLabel = document.getElementById('homeworkProgressLabel');
    var homeworkSubmitBtn = document.getElementById('homeworkSubmitBtn');
    var homeworkCancelEditBtn = document.getElementById('homeworkCancelEditBtn');
    var homeworkPanelTitle = document.getElementById('homeworkPanelTitle');
    var homeworkList = document.getElementById('homeworkList');
    var homeworkFilterClass = document.getElementById('homeworkFilterClass');

    var editingHomeworkId = null;
    var editingHomeworkFileURL = null;
    var editingHomeworkFileName = null;
    var allHomework = [];
    var homeworkListenerStarted = false;

    homeworkDropzone.addEventListener('click', function () { homeworkFileInput.click(); });
    homeworkDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); homeworkFileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      homeworkDropzone.addEventListener(evt, function (e) { e.preventDefault(); homeworkDropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      homeworkDropzone.addEventListener(evt, function (e) { e.preventDefault(); homeworkDropzone.classList.remove('dragover'); });
    });
    homeworkDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { homeworkFileInput.files = files; showHomeworkFile(files[0]); }
    });
    homeworkFileInput.addEventListener('change', function () {
      if (homeworkFileInput.files && homeworkFileInput.files.length) showHomeworkFile(homeworkFileInput.files[0]);
    });
    function showHomeworkFile(file) {
      homeworkFileName.textContent = file.name;
      homeworkSelectedFile.hidden = false;
    }
    homeworkFileRemove.addEventListener('click', function () {
      homeworkFileInput.value = '';
      homeworkSelectedFile.hidden = true;
    });

    function resetHomeworkForm() {
      homeworkForm.reset();
      homeworkFileInput.value = '';
      homeworkSelectedFile.hidden = true;
      editingHomeworkId = null;
      editingHomeworkFileURL = null;
      editingHomeworkFileName = null;
      homeworkPanelTitle.textContent = 'Assign Homework';
      homeworkSubmitBtn.querySelector('.btn-label').textContent = 'Assign Homework';
      homeworkCancelEditBtn.hidden = true;
    }

    homeworkCancelEditBtn.addEventListener('click', resetHomeworkForm);

    homeworkForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var classVal = document.getElementById('homeworkClass').value;
      var subjectVal = document.getElementById('homeworkSubject').value;
      var title = document.getElementById('homeworkTitle').value.trim();
      var description = document.getElementById('homeworkDescription').value.trim();
      var dueDate = document.getElementById('homeworkDueDate').value;
      var file = homeworkFileInput.files && homeworkFileInput.files[0];

      if (!classVal || !subjectVal || !title || !dueDate) {
        alert('Please fill in class, subject, title, and due date.');
        return;
      }
      if (file && file.size > 10 * 1024 * 1024) {
        alert('Attachment is too large. Maximum size is 10 MB.');
        return;
      }

      homeworkSubmitBtn.disabled = true;
      homeworkSubmitBtn.querySelector('.btn-label').textContent = editingHomeworkId ? 'Saving...' : 'Assigning...';

      try {
        var fileURL = editingHomeworkFileURL;
        var fileName = editingHomeworkFileName;

        if (file) {
          homeworkProgressWrapper.hidden = false;
          var result = await window.uploadFileToCloudinary(file, function (pct) {
            homeworkProgressFill.style.width = pct + '%';
            homeworkProgressLabel.textContent = 'Uploading... ' + pct + '%';
          });
          fileURL = result.secureUrl;
          fileName = file.name;
        }

        var homeworkData = {
          class: classVal,
          subject: subjectVal,
          title: title,
          description: description || null,
          dueDate: dueDate,
          fileURL: fileURL || null,
          fileName: fileName || null,
          updatedByUid: user.uid,
          updatedByName: profile.name,
          updatedAt: serverTimestamp()
        };

        if (editingHomeworkId) {
          await updateDoc(doc(db, 'homework', editingHomeworkId), homeworkData);

          // Parent Transparency: notify class + linked parents of the update
          var classStudentUids = allStudents.filter(function (s) { return s.class === classVal; }).map(function (s) { return s.uid; });
          var classStudentIds = allStudents.filter(function (s) { return s.class === classVal; }).map(function (s) { return s.studentId; });
          var linkedParentUids = allParents.filter(function (p) { return classStudentIds.indexOf(p.childStudentId) !== -1; }).map(function (p) { return p.uid; });
          var updateRecipients = classStudentUids.concat(linkedParentUids);

          if (updateRecipients.length > 0) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name,
              targetType: 'class',
              targetLabel: classVal,
              recipientUids: updateRecipients,
              title: 'Homework Updated: ' + title,
              message: subjectVal + ' — due ' + dueDate
            });
          }

        } else {
          homeworkData.createdByUid = user.uid;
          homeworkData.createdByName = profile.name;
          homeworkData.createdAt = serverTimestamp();
          await addDoc(collection(db, 'homework'), homeworkData);

          // Parent Transparency: notify every student in the class + their linked parents
          var newClassStudentUids = allStudents.filter(function (s) { return s.class === classVal; }).map(function (s) { return s.uid; });
          var newClassStudentIds = allStudents.filter(function (s) { return s.class === classVal; }).map(function (s) { return s.studentId; });
          var newLinkedParentUids = allParents.filter(function (p) { return newClassStudentIds.indexOf(p.childStudentId) !== -1; }).map(function (p) { return p.uid; });
          var newRecipients = newClassStudentUids.concat(newLinkedParentUids);

          if (newRecipients.length > 0) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name,
              targetType: 'class',
              targetLabel: classVal,
              recipientUids: newRecipients,
              title: 'New Homework: ' + title,
              message: subjectVal + ' — due ' + dueDate
            });
          }
        }

        resetHomeworkForm();

      } catch (err) {
        console.error(err);
        alert('Could not save homework: ' + err.message);
      }

      homeworkProgressWrapper.hidden = true;
      homeworkSubmitBtn.disabled = false;
    });

    function renderHomeworkList() {
      var filterVal = homeworkFilterClass.value;
      var filtered = filterVal === 'all' ? allHomework : allHomework.filter(function (h) { return h.class === filterVal; });

      if (filtered.length === 0) {
        homeworkList.innerHTML = '<p class="documents-empty-state">No homework assigned yet.</p>';
        return;
      }

      homeworkList.innerHTML = filtered.map(function (h) {
        var attachmentLink = h.fileURL
          ? ' • <a href="' + h.fileURL + '" target="_blank" rel="noopener">' + escapeHtml(h.fileName || 'View attachment') + '</a>'
          : '';
        return (
          '<article class="document-item">' +
            '<div class="document-item-main">' +
              '<span class="document-item-icon">📚</span>' +
              '<div>' +
                '<h4>' + escapeHtml(h.title) + ' — ' + escapeHtml(h.class) + ' (' + escapeHtml(h.subject) + ')</h4>' +
                '<p>Due ' + escapeHtml(h.dueDate) + attachmentLink + '</p>' +
              '</div>' +
            '</div>' +
            '<div class="btn-group">' +
              '<button class="btn btn-ghost btn-sm homework-edit-btn" data-id="' + h.id + '">Edit</button>' +
              '<button class="btn btn-danger btn-sm homework-delete-btn" data-id="' + h.id + '">Delete</button>' +
            '</div>' +
          '</article>'
        );
      }).join('');

      homeworkList.querySelectorAll('.homework-edit-btn').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var h = allHomework.find(function (item) { return item.id === btn.getAttribute('data-id'); });
          if (!h) return;

          editingHomeworkId = h.id;
          editingHomeworkFileURL = h.fileURL || null;
          editingHomeworkFileName = h.fileName || null;

          document.getElementById('homeworkClass').value = h.class;
          document.getElementById('homeworkSubject').value = h.subject;
          document.getElementById('homeworkTitle').value = h.title;
          document.getElementById('homeworkDescription').value = h.description || '';
          document.getElementById('homeworkDueDate').value = h.dueDate;

          if (h.fileURL) {
            homeworkFileName.textContent = h.fileName || 'Current attachment';
            homeworkSelectedFile.hidden = false;
          } else {
            homeworkSelectedFile.hidden = true;
          }

          homeworkPanelTitle.textContent = 'Edit Homework';
          homeworkSubmitBtn.querySelector('.btn-label').textContent = 'Save Changes';
          homeworkCancelEditBtn.hidden = false;
          window.scrollTo({ top: 0, behavior: 'smooth' });
        });
      });

      homeworkList.querySelectorAll('.homework-delete-btn').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          if (!confirm('Delete this homework? This cannot be undone.')) return;
          btn.disabled = true;
          try {
            await deleteDoc(doc(db, 'homework', btn.getAttribute('data-id')));
          } catch (err) {
            alert('Could not delete: ' + err.message);
            btn.disabled = false;
          }
        });
      });
    }

    homeworkFilterClass.addEventListener('change', renderHomeworkList);

    function startHomeworkListenerIfNeeded() {
      if (homeworkListenerStarted) return;
      homeworkListenerStarted = true;
      var homeworkQuery = query(collection(db, 'homework'), orderBy('createdAt', 'desc'));
      onSnapshot(homeworkQuery, function (snapshot) {
        allHomework = [];
        snapshot.forEach(function (docSnap) {
          var data = docSnap.data();
          data.id = docSnap.id;
          allHomework.push(data);
        });
        renderHomeworkList();
      }, function (err) {
        console.error('Homework listener error:', err);
        homeworkList.innerHTML = '<p class="documents-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* =====================================================
       RESOURCE CENTRE
    ===================================================== */
    var resourceDropzone = document.getElementById('resourceDropzone');
    var resourceFileInput = document.getElementById('resourceFileInput');
    var resourceSelectedFile = document.getElementById('resourceSelectedFile');
    var resourceFileName = document.getElementById('resourceFileName');
    var resourceFileRemove = document.getElementById('resourceFileRemove');
    var resourceUploadForm = document.getElementById('resourceUploadForm');
    var resourceProgressWrapper = document.getElementById('resourceProgressWrapper');
    var resourceProgressFill = document.getElementById('resourceProgressFill');
    var resourceProgressLabel = document.getElementById('resourceProgressLabel');
    var resourceUploadSubmitBtn = document.getElementById('resourceUploadSubmitBtn');
    var uploadedResourcesList = document.getElementById('uploadedResourcesList');
    var resourcesListenerStarted = false;

    resourceDropzone.addEventListener('click', function () { resourceFileInput.click(); });
    resourceDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); resourceFileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      resourceDropzone.addEventListener(evt, function (e) { e.preventDefault(); resourceDropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      resourceDropzone.addEventListener(evt, function (e) { e.preventDefault(); resourceDropzone.classList.remove('dragover'); });
    });
    resourceDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { resourceFileInput.files = files; showResourceFile(files[0]); }
    });
    resourceFileInput.addEventListener('change', function () {
      if (resourceFileInput.files && resourceFileInput.files.length) showResourceFile(resourceFileInput.files[0]);
    });
    function showResourceFile(file) {
      resourceFileName.textContent = file.name;
      resourceSelectedFile.hidden = false;
    }
    resourceFileRemove.addEventListener('click', function () {
      resourceFileInput.value = '';
      resourceSelectedFile.hidden = true;
    });

    resourceUploadForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var file = resourceFileInput.files && resourceFileInput.files[0];
      var title = document.getElementById('resourceUploadTitle').value.trim();
      var classVal = document.getElementById('resourceUploadClass').value;
      var categoryVal = document.getElementById('resourceUploadCategory').value;

      if (!file || !title || !classVal || !categoryVal) {
        alert('Please fill in all fields and choose a file.');
        return;
      }
      if (file.size > 20 * 1024 * 1024) {
        alert('File is too large. Maximum size is 20 MB.');
        return;
      }

      resourceUploadSubmitBtn.disabled = true;
      resourceUploadSubmitBtn.querySelector('.btn-label').textContent = 'Uploading...';
      resourceProgressWrapper.hidden = false;

      try {
        var result = await window.uploadFileToCloudinary(file, function (pct) {
          resourceProgressFill.style.width = pct + '%';
          resourceProgressLabel.textContent = 'Uploading... ' + pct + '%';
        });

        await addDoc(collection(db, 'resources'), {
          title: title,
          class: classVal,
          category: categoryVal,
          fileName: file.name,
          fileURL: result.secureUrl,
          uploadedByUid: user.uid,
          uploadedByName: profile.name,
          uploadedAt: serverTimestamp()
        });

        resourceUploadForm.reset();
        resourceFileInput.value = '';
        resourceSelectedFile.hidden = true;
        resourceProgressWrapper.hidden = true;
        alert('Resource uploaded successfully!');

      } catch (err) {
        console.error(err);
        alert('Upload failed: ' + err.message);
        resourceProgressWrapper.hidden = true;
      }

      resourceUploadSubmitBtn.disabled = false;
      resourceUploadSubmitBtn.querySelector('.btn-label').textContent = 'Upload Resource';
    });

    function startResourcesListenerIfNeeded() {
      if (resourcesListenerStarted) return;
      resourcesListenerStarted = true;
      var resourcesQuery = query(collection(db, 'resources'), orderBy('uploadedAt', 'desc'));
      onSnapshot(resourcesQuery, function (snapshot) {
        if (snapshot.empty) {
          uploadedResourcesList.innerHTML = '<p class="documents-empty-state">No resources uploaded yet.</p>';
          return;
        }
        uploadedResourcesList.innerHTML = snapshot.docs.map(function (docSnap) {
          var r = docSnap.data();
          return (
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">📂</span>' +
                '<div><h4>' + escapeHtml(r.title || 'Untitled') + '</h4>' +
                '<p>' + escapeHtml(r.class || '') + ' • ' + escapeHtml(r.category || '') + '</p></div>' +
              '</div>' +
              '<div class="btn-group">' +
                '<a href="' + r.fileURL + '" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">View</a>' +
                '<button class="btn btn-danger btn-sm resource-delete-btn" data-id="' + docSnap.id + '">Delete</button>' +
              '</div>' +
            '</article>'
          );
        }).join('');

        uploadedResourcesList.querySelectorAll('.resource-delete-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            if (!confirm('Delete this resource? This cannot be undone.')) return;
            btn.disabled = true;
            try {
              await deleteDoc(doc(db, 'resources', btn.getAttribute('data-id')));
            } catch (err) {
              alert('Could not delete: ' + err.message);
              btn.disabled = false;
            }
          });
        });
      }, function (err) {
        console.error('Resources listener error:', err);
        uploadedResourcesList.innerHTML = '<p class="documents-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* =====================================================
       PUBLISH NEWS
    ===================================================== */
    var newsDropzone = document.getElementById('newsDropzone');
    var newsFileInput = document.getElementById('newsFileInput');
    var newsSelectedFile = document.getElementById('newsSelectedFile');
    var newsFileName = document.getElementById('newsFileName');
    var newsFileRemove = document.getElementById('newsFileRemove');
    var newsPublishForm = document.getElementById('newsPublishForm');
    var newsProgressWrapper = document.getElementById('newsProgressWrapper');
    var newsProgressFill = document.getElementById('newsProgressFill');
    var newsProgressLabel = document.getElementById('newsProgressLabel');
    var newsPublishSubmitBtn = document.getElementById('newsPublishSubmitBtn');
    var publishedNewsList = document.getElementById('publishedNewsList');
    var newsListenerStarted = false;

    newsDropzone.addEventListener('click', function () { newsFileInput.click(); });
    newsDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); newsFileInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      newsDropzone.addEventListener(evt, function (e) { e.preventDefault(); newsDropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      newsDropzone.addEventListener(evt, function (e) { e.preventDefault(); newsDropzone.classList.remove('dragover'); });
    });
    newsDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { newsFileInput.files = files; showNewsFile(files[0]); }
    });
    newsFileInput.addEventListener('change', function () {
      if (newsFileInput.files && newsFileInput.files.length) showNewsFile(newsFileInput.files[0]);
    });
    function showNewsFile(file) {
      newsFileName.textContent = file.name;
      newsSelectedFile.hidden = false;
    }
    newsFileRemove.addEventListener('click', function () {
      newsFileInput.value = '';
      newsSelectedFile.hidden = true;
    });

    newsPublishForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var type = document.getElementById('newsPublishType').value;
      var title = document.getElementById('newsPublishTitle').value.trim();
      var body = document.getElementById('newsPublishBody').value.trim();
      var file = newsFileInput.files && newsFileInput.files[0];

      if (!type || !title || !body) {
        alert('Please select a type, and fill in title and body.');
        return;
      }
      if (file && file.size > 50 * 1024 * 1024) {
        alert('Attachment is too large. Maximum size is 50 MB.');
        return;
      }

      newsPublishSubmitBtn.disabled = true;
      newsPublishSubmitBtn.querySelector('.btn-label').textContent = 'Publishing...';

      try {
        var fileURL = null, fileName = null;

        if (file) {
          newsProgressWrapper.hidden = false;
          var result = await window.uploadFileToCloudinary(file, function (pct) {
            newsProgressFill.style.width = pct + '%';
            newsProgressLabel.textContent = 'Uploading... ' + pct + '%';
          });
          fileURL = result.secureUrl;
          fileName = file.name;
        }

        await addDoc(collection(db, 'news'), {
          type: type,
          title: title,
          body: body,
          fileURL: fileURL,
          fileName: fileName,
          publishedByUid: user.uid,
          publishedByName: profile.name,
          publishedAt: serverTimestamp()
        });

        // Parent Transparency / spec requirement: notify every
        // student and parent the moment news/newsletter is published.
        try {
          var schoolWideRecipients = allStudents.map(function (s) { return s.uid; })
            .concat(allParents.map(function (p) { return p.uid; }));
          if (schoolWideRecipients.length > 0) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name,
              targetType: 'school',
              targetLabel: 'Whole School',
              recipientUids: schoolWideRecipients,
              title: 'New ' + type + ': ' + title,
              message: body.length > 120 ? body.slice(0, 120) + '…' : body
            });
          }
        } catch (notifyErr) {
          console.error('Could not send news notification:', notifyErr);
        }

        newsPublishForm.reset();
        newsFileInput.value = '';
        newsSelectedFile.hidden = true;
        newsProgressWrapper.hidden = true;
        alert('Published successfully! Students and parents have been notified.');

      } catch (err) {
        console.error(err);
        alert('Could not publish: ' + err.message);
        newsProgressWrapper.hidden = true;
      }

      newsPublishSubmitBtn.disabled = false;
      newsPublishSubmitBtn.querySelector('.btn-label').textContent = 'Publish & Notify Everyone';
    });

    function startNewsListenerIfNeeded() {
      if (newsListenerStarted) return;
      newsListenerStarted = true;
      var newsQuery = query(collection(db, 'news'), orderBy('publishedAt', 'desc'));
      onSnapshot(newsQuery, function (snapshot) {
        if (snapshot.empty) {
          publishedNewsList.innerHTML = '<p class="documents-empty-state">Nothing published yet.</p>';
          return;
        }
        publishedNewsList.innerHTML = snapshot.docs.map(function (docSnap) {
          var n = docSnap.data();
          return (
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">📰</span>' +
                '<div><h4>' + escapeHtml(n.title || 'Untitled') + '</h4>' +
                '<p>' + escapeHtml(n.type || '') + (n.fileURL ? ' • <a href="' + n.fileURL + '" target="_blank" rel="noopener">View attachment</a>' : '') + '</p></div>' +
              '</div>' +
              '<button class="btn btn-danger btn-sm news-delete-btn" data-id="' + docSnap.id + '">Delete</button>' +
            '</article>'
          );
        }).join('');

        publishedNewsList.querySelectorAll('.news-delete-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            if (!confirm('Delete this published item? This cannot be undone.')) return;
            btn.disabled = true;
            try {
              await deleteDoc(doc(db, 'news', btn.getAttribute('data-id')));
            } catch (err) {
              alert('Could not delete: ' + err.message);
              btn.disabled = false;
            }
          });
        });
      }, function (err) {
        console.error('News listener error:', err);
        publishedNewsList.innerHTML = '<p class="documents-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* =====================================================
       SCHOOL BLOG
    ===================================================== */
    var blogCoverDropzone = document.getElementById('blogCoverDropzone');
    var blogCoverInput = document.getElementById('blogCoverInput');
    var blogCoverSelected = document.getElementById('blogCoverSelected');
    var blogCoverName = document.getElementById('blogCoverName');
    var blogCoverRemove = document.getElementById('blogCoverRemove');
    var blogPublishForm = document.getElementById('blogPublishForm');
    var blogProgressWrapper = document.getElementById('blogProgressWrapper');
    var blogProgressFill = document.getElementById('blogProgressFill');
    var blogProgressLabel = document.getElementById('blogProgressLabel');
    var blogPublishSubmitBtn = document.getElementById('blogPublishSubmitBtn');
    var publishedBlogList = document.getElementById('publishedBlogList');
    var blogListenerStarted = false;

    blogCoverDropzone.addEventListener('click', function () { blogCoverInput.click(); });
    blogCoverDropzone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); blogCoverInput.click(); }
    });
    ['dragenter', 'dragover'].forEach(function (evt) {
      blogCoverDropzone.addEventListener(evt, function (e) { e.preventDefault(); blogCoverDropzone.classList.add('dragover'); });
    });
    ['dragleave', 'drop'].forEach(function (evt) {
      blogCoverDropzone.addEventListener(evt, function (e) { e.preventDefault(); blogCoverDropzone.classList.remove('dragover'); });
    });
    blogCoverDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { blogCoverInput.files = files; showBlogCover(files[0]); }
    });
    blogCoverInput.addEventListener('change', function () {
      if (blogCoverInput.files && blogCoverInput.files.length) showBlogCover(blogCoverInput.files[0]);
    });
    function showBlogCover(file) {
      blogCoverName.textContent = file.name;
      blogCoverSelected.hidden = false;
    }
    blogCoverRemove.addEventListener('click', function () {
      blogCoverInput.value = '';
      blogCoverSelected.hidden = true;
    });

    blogPublishForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var category = document.getElementById('blogCategorySelect').value;
      var title = document.getElementById('blogTitleInput').value.trim();
      var body = document.getElementById('blogBodyInput').value.trim();
      var coverFile = blogCoverInput.files && blogCoverInput.files[0];

      if (!category || !title || !body) {
        alert('Please select a category, and fill in title and article body.');
        return;
      }
      if (coverFile && coverFile.size > 10 * 1024 * 1024) {
        alert('Cover image is too large. Maximum size is 10 MB.');
        return;
      }

      blogPublishSubmitBtn.disabled = true;
      blogPublishSubmitBtn.querySelector('.btn-label').textContent = 'Publishing...';

      try {
        var coverImageURL = null;

        if (coverFile) {
          blogProgressWrapper.hidden = false;
          var result = await window.uploadFileToCloudinary(coverFile, function (pct) {
            blogProgressFill.style.width = pct + '%';
            blogProgressLabel.textContent = 'Uploading... ' + pct + '%';
          });
          coverImageURL = result.secureUrl;
        }

        await addDoc(collection(db, 'blog'), {
          category: category,
          title: title,
          body: body,
          coverImageURL: coverImageURL,
          publishedByUid: user.uid,
          publishedByName: profile.name,
          publishedAt: serverTimestamp()
        });

        try {
          startParentsListenerIfNeeded();
          var blogUids = resolveRecipients('school', null, allStudents, allParents || []);
          if (blogUids.length) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name || 'Staff',
              targetType: 'school',
              targetLabel: 'Whole School',
              recipientUids: blogUids,
              title: 'New Blog Post',
              message: (title || 'A new article') + ' has been published on the School Blog.'
            });
          }
        } catch (ne) { console.warn('Blog notify failed', ne); }

        blogPublishForm.reset();
        blogCoverInput.value = '';
        blogCoverSelected.hidden = true;
        blogProgressWrapper.hidden = true;
        alert('Article published!');

      } catch (err) {
        console.error(err);
        alert('Could not publish: ' + err.message);
        blogProgressWrapper.hidden = true;
      }

      blogPublishSubmitBtn.disabled = false;
      blogPublishSubmitBtn.querySelector('.btn-label').textContent = 'Publish Article';
    });

    function startBlogListenerIfNeeded() {
      if (blogListenerStarted) return;
      blogListenerStarted = true;
      var blogQuery = query(collection(db, 'blog'), orderBy('publishedAt', 'desc'));
      onSnapshot(blogQuery, function (snapshot) {
        if (snapshot.empty) {
          publishedBlogList.innerHTML = '<p class="documents-empty-state">Nothing published yet.</p>';
          return;
        }
        publishedBlogList.innerHTML = snapshot.docs.map(function (docSnap) {
          var p = docSnap.data();
          return (
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">✍️</span>' +
                '<div><h4>' + escapeHtml(p.title || 'Untitled') + '</h4>' +
                '<p>' + escapeHtml(p.category || '') + '</p></div>' +
              '</div>' +
              '<button class="btn btn-danger btn-sm blog-delete-btn" data-id="' + docSnap.id + '">Delete</button>' +
            '</article>'
          );
        }).join('');

        publishedBlogList.querySelectorAll('.blog-delete-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            if (!confirm('Delete this article? This cannot be undone.')) return;
            btn.disabled = true;
            try {
              await deleteDoc(doc(db, 'blog', btn.getAttribute('data-id')));
            } catch (err) {
              alert('Could not delete: ' + err.message);
              btn.disabled = false;
            }
          });
        });
      }, function (err) {
        console.error('Blog listener error:', err);
        publishedBlogList.innerHTML = '<p class="documents-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* =====================================================
       MEDIA CENTRE
    ===================================================== */
    var mediaDropzone = document.getElementById('mediaDropzone');
    var mediaFileInput = document.getElementById('mediaFileInput');
    var mediaSelectedFile = document.getElementById('mediaSelectedFile');
    var mediaFileName = document.getElementById('mediaFileName');
    var mediaFileRemove = document.getElementById('mediaFileRemove');
    var mediaUploadForm = document.getElementById('mediaUploadForm');
    var mediaProgressWrapper = document.getElementById('mediaProgressWrapper');
    var mediaProgressFill = document.getElementById('mediaProgressFill');
    var mediaProgressLabel = document.getElementById('mediaProgressLabel');
    var mediaUploadSubmitBtn = document.getElementById('mediaUploadSubmitBtn');
    var uploadedMediaList = document.getElementById('uploadedMediaList');
    var mediaListenerStarted = false;

    mediaDropzone.addEventListener('click', function () { mediaFileInput.click(); });
    mediaDropzone.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); mediaFileInput.click(); } });
    ['dragenter', 'dragover'].forEach(function (evt) { mediaDropzone.addEventListener(evt, function (e) { e.preventDefault(); mediaDropzone.classList.add('dragover'); }); });
    ['dragleave', 'drop'].forEach(function (evt) { mediaDropzone.addEventListener(evt, function (e) { e.preventDefault(); mediaDropzone.classList.remove('dragover'); }); });
    mediaDropzone.addEventListener('drop', function (e) {
      var files = e.dataTransfer.files;
      if (files && files.length) { mediaFileInput.files = files; showMediaFile(files[0]); }
    });
    mediaFileInput.addEventListener('change', function () { if (mediaFileInput.files && mediaFileInput.files.length) showMediaFile(mediaFileInput.files[0]); });
    function showMediaFile(file) { mediaFileName.textContent = file.name; mediaSelectedFile.hidden = false; }
    mediaFileRemove.addEventListener('click', function () { mediaFileInput.value = ''; mediaSelectedFile.hidden = true; });

    // Show custom activity field when "Other" selected
    var mediaEventSelectEl = document.getElementById('mediaEventSelect');
    var mediaEventCustomWrap = document.getElementById('mediaEventCustomWrap');
    if (mediaEventSelectEl) {
      mediaEventSelectEl.addEventListener('change', function () {
        if (mediaEventCustomWrap) mediaEventCustomWrap.hidden = mediaEventSelectEl.value !== 'Other';
      });
    }
    // Default event date = today
    var mediaDateInputEl = document.getElementById('mediaDateInput');
    if (mediaDateInputEl && !mediaDateInputEl.value) {
      mediaDateInputEl.value = new Date().toISOString().slice(0, 10);
    }

    mediaUploadForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      var file = mediaFileInput.files && mediaFileInput.files[0];
      var title = document.getElementById('mediaTitleInput').value.trim();
      var eventSelect = document.getElementById('mediaEventSelect').value;
      var eventCustom = (document.getElementById('mediaEventCustom') && document.getElementById('mediaEventCustom').value.trim()) || '';
      var eventName = eventSelect === 'Other' ? eventCustom : eventSelect;
      var sessionVal = document.getElementById('mediaSessionSelect').value;
      var dateVal = document.getElementById('mediaDateInput').value;
      var classVal = document.getElementById('mediaClassSelect').value || 'all';

      if (!file || !title || !eventName || !sessionVal || !dateVal) {
        alert('Please fill Title, Activity, Academic Year, Date and choose a file.');
        return;
      }
      if (file.size > 50 * 1024 * 1024) {
        alert('File is too large. Maximum size is 50 MB.');
        return;
      }
      if (!window.uploadFileToCloudinary) {
        alert('Upload helper not loaded. Refresh the page and try again.');
        return;
      }

      mediaUploadSubmitBtn.disabled = true;
      mediaUploadSubmitBtn.querySelector('.btn-label').textContent = 'Uploading...';
      mediaProgressWrapper.hidden = false;

      try {
        var result = await window.uploadFileToCloudinary(file, function (pct) {
          mediaProgressFill.style.width = pct + '%';
          mediaProgressLabel.textContent = 'Uploading... ' + pct + '%';
        });

        await addDoc(collection(db, 'media'), {
          title: title,
          event: eventName,
          session: sessionVal,
          eventDate: dateVal,
          class: classVal,
          mediaType: /\.(mp4|mov|avi|webm)$/i.test(file.name) ? 'video' : 'image',
          fileURL: result.secureUrl,
          fileName: file.name,
          uploadedByUid: user.uid,
          uploadedByName: profile.name || 'Staff',
          uploadedAt: serverTimestamp()
        });

        // Auto-notify students (+ parents if loaded)
        try {
          startParentsListenerIfNeeded();
          var uids = [];
          if (classVal && classVal !== 'all') {
            uids = resolveRecipients('class', classVal, allStudents, allParents || []);
            var parentUids = resolveRecipients('allParents', null, allStudents, allParents || []);
            uids = uids.concat(parentUids);
          } else {
            uids = resolveRecipients('school', null, allStudents, allParents || []);
          }
          // unique
          uids = uids.filter(function (v, i, a) { return a.indexOf(v) === i; });
          if (uids.length) {
            await sendNotification({
              senderUid: user.uid,
              senderName: profile.name || 'Staff',
              targetType: classVal !== 'all' ? 'class' : 'school',
              targetLabel: classVal !== 'all' ? classVal : 'Whole School',
              recipientUids: uids,
              title: 'New Media: ' + title,
              message: eventName + ' (' + dateVal + ', ' + sessionVal + ') has been added to Media Centre.'
            });
          }
        } catch (notifyErr) {
          console.warn('Media notify failed:', notifyErr);
        }

        mediaUploadForm.reset();
        mediaFileInput.value = '';
        mediaSelectedFile.hidden = true;
        mediaProgressWrapper.hidden = true;
        if (mediaDateInputEl) mediaDateInputEl.value = new Date().toISOString().slice(0, 10);
        alert('Media uploaded successfully!');
      } catch (err) {
        console.error(err);
        alert('Upload failed: ' + err.message);
        mediaProgressWrapper.hidden = true;
      }

      mediaUploadSubmitBtn.disabled = false;
      mediaUploadSubmitBtn.querySelector('.btn-label').textContent = 'Upload Media';
    });

    function startMediaListenerIfNeeded() {
      if (mediaListenerStarted) return;
      mediaListenerStarted = true;
      onSnapshot(query(collection(db, 'media'), orderBy('uploadedAt', 'desc')), function (snapshot) {
        if (snapshot.empty) {
          uploadedMediaList.innerHTML = '<p class="documents-empty-state">No media uploaded yet.</p>';
          return;
        }
        uploadedMediaList.innerHTML = snapshot.docs.map(function (docSnap) {
          var m = docSnap.data();
          var meta = [m.event, m.session, m.eventDate, m.class && m.class !== 'all' ? m.class : ''].filter(Boolean).join(' • ');
          return (
            '<article class="document-item">' +
              '<div class="document-item-main">' +
                '<span class="document-item-icon">' + (m.mediaType === 'video' ? '🎬' : '🖼️') + '</span>' +
                '<div><h4>' + escapeHtml(m.title || 'Untitled') + '</h4>' +
                '<p>' + escapeHtml(meta) + '</p></div>' +
              '</div>' +
              '<button class="btn btn-danger btn-sm media-delete-btn" data-id="' + docSnap.id + '">Delete</button>' +
            '</article>'
          );
        }).join('');
        uploadedMediaList.querySelectorAll('.media-delete-btn').forEach(function (btn) {
          btn.addEventListener('click', async function () {
            if (!confirm('Delete this media item? This cannot be undone.')) return;
            btn.disabled = true;
            try { await deleteDoc(doc(db, 'media', btn.getAttribute('data-id'))); }
            catch (err) { alert('Could not delete: ' + err.message); btn.disabled = false; }
          });
        });
      }, function (err) {
        console.error('Media listener error:', err);
        uploadedMediaList.innerHTML = '<p class="documents-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' + escapeHtml(err.message) + '</p>';
      });
    }

    /* =====================================================
       APPOINTMENTS — APPROVE / REJECT
    ===================================================== */
    var staffAppointmentsList = document.getElementById('staffAppointmentsList');
    var apptQuery = query(collection(db, 'appointments'), orderBy('createdAt', 'desc'));

    onSnapshot(apptQuery, function (snapshot) {
      var appts = [];
      snapshot.forEach(function (docSnap) {
        var data = docSnap.data();
        data.id = docSnap.id;
        appts.push(data);
      });

      document.getElementById('statPendingAppts').textContent =
        appts.filter(function (a) { return a.status === 'pending'; }).length;

      if (appts.length === 0) {
        staffAppointmentsList.innerHTML = '<p class="list-empty-state">No appointment requests yet.</p>';
        return;
      }

      staffAppointmentsList.innerHTML = appts.map(function (a) {
        var actions = a.status === 'pending'
          ? '<div class="btn-group">' +
              '<button class="btn btn-success btn-sm" data-appt-action="approved" data-id="' + a.id + '">✓ Approve</button>' +
              '<button class="btn btn-danger btn-sm" data-appt-action="rejected" data-id="' + a.id + '">✕ Reject</button>' +
            '</div>'
          : '<span class="status-badge ' + (a.status === 'approved' ? 'green' : 'red') + '">' + capitalize(a.status) + '</span>';

        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📅</span>' +
            '<div style="flex:1;">' +
              '<h4>' + escapeHtml(a.purpose || 'Appointment') + ' — ' + escapeHtml(a.childName || '') + '</h4>' +
              '<p>Parent: ' + escapeHtml(a.parentName || '—') + ' • Preferred: ' + escapeHtml(a.preferredDate || '') + ' ' + escapeHtml(a.preferredTime || '') + '</p>' +
              (a.message ? '<p>"' + escapeHtml(a.message) + '"</p>' : '') +
            '</div>' +
            actions +
          '</div>'
        );
      }).join('');

      staffAppointmentsList.querySelectorAll('[data-appt-action]').forEach(function (btn) {
        btn.addEventListener('click', async function () {
          var id = btn.getAttribute('data-id');
          var newStatus = btn.getAttribute('data-appt-action');
          btn.disabled = true;
          try {
            await updateDoc(doc(db, 'appointments', id), { status: newStatus });

            // Parent Transparency: notify the parent who requested it
            try {
              var apptData = appts.find(function (a) { return a.id === id; });
              if (apptData && apptData.parentUid) {
                await sendNotification({
                  senderUid: user.uid,
                  senderName: profile.name,
                  targetType: 'parent',
                  targetLabel: apptData.parentName || 'Parent',
                  recipientUids: [apptData.parentUid],
                  title: newStatus === 'approved' ? 'Appointment Approved' : 'Appointment Rejected',
                  message: (apptData.purpose || 'Your appointment request') + ' for ' + (apptData.preferredDate || '') + ' has been ' + newStatus + '.'
                });
              }
            } catch (notifyErr) {
              console.error('Could not send appointment notification:', notifyErr);
            }

          } catch (err) {
            alert('Could not update: ' + err.message);
            btn.disabled = false;
          }
        });
      });
    }, function (err) {
      console.error('Appointments listener error:', err);
      staffAppointmentsList.innerHTML =
        '<p class="list-empty-state" style="color:var(--color-red); font-family:monospace; font-size:11px;">' +
        escapeHtml(err.message) + '</p>';
    });

    /* =====================================================
       NOTIFICATIONS — Send Notification panel
    ===================================================== */
    var allParents = [];
    var parentsListenerStarted = false;

    function startParentsListenerIfNeeded() {
      if (parentsListenerStarted) return;
      parentsListenerStarted = true;
      var parentsQuery = query(collection(db, 'users'), where('role', '==', 'parent'));
      onSnapshot(parentsQuery, function (snapshot) {
        allParents = [];
        snapshot.forEach(function (docSnap) {
          var data = docSnap.data();
          data.uid = docSnap.id;
          allParents.push(data);
        });
        populateParentPicker();
      }, function (err) { console.error('Parents listener error:', err); });
    }

    var notifyTarget = document.getElementById('notifyTarget');
    var notifyStudentPickerGroup = document.getElementById('notifyStudentPickerGroup');
    var notifyParentPickerGroup = document.getElementById('notifyParentPickerGroup');
    var notifyClassPickerGroup = document.getElementById('notifyClassPickerGroup');
    var notifySectionPickerGroup = document.getElementById('notifySectionPickerGroup');
    var notifyStudentPicker = document.getElementById('notifyStudentPicker');
    var notifyParentPicker = document.getElementById('notifyParentPicker');
    var notifyClassPicker = document.getElementById('notifyClassPicker');
    var notifySectionPicker = document.getElementById('notifySectionPicker');
    var notifyForm = document.getElementById('notifyForm');
    var notifySubmitBtn = document.getElementById('notifySubmitBtn');

    function populateStudentPickerForNotify() {
      notifyStudentPicker.innerHTML = '<option value="" disabled selected>Choose a student...</option>' +
        allStudents.map(function (s) {
          return '<option value="' + s.uid + '">' + escapeHtml(s.name || 'Unnamed') + ' (' + escapeHtml(s.studentId || 'no ID') + ')</option>';
        }).join('');
    }

    function populateParentPicker() {
      notifyParentPicker.innerHTML = '<option value="" disabled selected>Choose a parent...</option>' +
        allParents.map(function (p) {
          return '<option value="' + p.uid + '">' + escapeHtml(p.name || 'Unnamed') + ' (' + escapeHtml(p.email || '') + ')</option>';
        }).join('');
    }

    function updateNotifyPickerVisibility() {
      var val = notifyTarget.value;
      notifyStudentPickerGroup.style.display = val === 'student' ? '' : 'none';
      notifyParentPickerGroup.style.display = val === 'parent' ? '' : 'none';
      notifyClassPickerGroup.style.display = (val === 'class' || val === 'section') ? '' : 'none';
      notifySectionPickerGroup.style.display = val === 'section' ? '' : 'none';
    }

    notifyTarget.addEventListener('change', updateNotifyPickerVisibility);
    updateNotifyPickerVisibility();
    populateStudentPickerForNotify();

    /* Quick lookup: type a Student's SIS ID directly */
    document.getElementById('notifyStudentIdLookupBtn').addEventListener('click', function () {
      var typedId = document.getElementById('notifyStudentIdLookup').value.trim().toLowerCase();
      var errorEl = document.getElementById('notifyStudentIdLookupError');
      var match = allStudents.find(function (s) { return (s.studentId || '').toLowerCase() === typedId; });

      if (!match) {
        errorEl.style.display = 'block';
        return;
      }
      errorEl.style.display = 'none';
      notifyStudentPicker.value = match.uid;
      document.getElementById('notifyStudentIdLookup').value = '';
    });

    /* Quick lookup: type the child's SIS ID to find the linked Parent */
    document.getElementById('notifyParentIdLookupBtn').addEventListener('click', function () {
      var typedId = document.getElementById('notifyParentIdLookup').value.trim().toLowerCase();
      var errorEl = document.getElementById('notifyParentIdLookupError');
      var match = allParents.find(function (p) { return (p.childStudentId || '').toLowerCase() === typedId; });

      if (!match) {
        errorEl.style.display = 'block';
        return;
      }
      errorEl.style.display = 'none';
      notifyParentPicker.value = match.uid;
      document.getElementById('notifyParentIdLookup').value = '';
    });

    notifyForm.addEventListener('submit', async function (e) {
      e.preventDefault();

      var targetType = notifyTarget.value;
      var title = document.getElementById('notifyTitle').value.trim();
      var message = document.getElementById('notifyMessage').value.trim();

      if (!title || !message) {
        alert('Please fill in both a title and a message.');
        return;
      }

      var targetValue = null;
      var targetLabel = '';

      if (targetType === 'student') {
        targetValue = notifyStudentPicker.value;
        if (!targetValue) { alert('Please choose a student.'); return; }
        targetLabel = notifyStudentPicker.options[notifyStudentPicker.selectedIndex].textContent;
      } else if (targetType === 'parent') {
        targetValue = notifyParentPicker.value;
        if (!targetValue) { alert('Please choose a parent.'); return; }
        targetLabel = notifyParentPicker.options[notifyParentPicker.selectedIndex].textContent;
      } else if (targetType === 'class') {
        targetValue = notifyClassPicker.value;
        if (!targetValue) { alert('Please select a class.'); return; }
        targetLabel = targetValue;
      } else if (targetType === 'section') {
        var cls = notifyClassPicker.value;
        var sec = notifySectionPicker.value;
        if (!cls || !sec) { alert('Please select both a class and a section.'); return; }
        targetValue = cls + '|' + sec;
        targetLabel = cls + ' - Section ' + sec;
      } else if (targetType === 'allStudents') {
        targetLabel = 'All Students';
      } else if (targetType === 'allParents') {
        targetLabel = 'All Parents';
      } else if (targetType === 'school') {
        targetLabel = 'Whole School';
      }

      var recipientUids = resolveRecipients(targetType, targetValue, allStudents, allParents);

      notifySubmitBtn.disabled = true;
      notifySubmitBtn.querySelector('.btn-label').textContent = 'Sending...';

      try {
        await sendNotification({
          senderUid: user.uid,
          senderName: profile.name,
          targetType: targetType,
          targetLabel: targetLabel,
          recipientUids: recipientUids,
          title: title,
          message: message
        });
        notifyForm.reset();
        updateNotifyPickerVisibility();
        alert('Notification sent to ' + recipientUids.length + ' recipient(s).');
      } catch (err) {
        alert('Could not send: ' + err.message);
      }

      notifySubmitBtn.disabled = false;
      notifySubmitBtn.querySelector('.btn-label').textContent = 'Send Notification';
    });

    watchSentNotifications(user.uid, function (list) {
      var sentList = document.getElementById('sentNotificationsList');
      if (list.length === 0) {
        sentList.innerHTML = '<p class="list-empty-state">No notifications sent yet.</p>';
        return;
      }
      sentList.innerHTML = list.map(function (n) {
        var dateStr = n.createdAt && n.createdAt.toDate
          ? n.createdAt.toDate().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
          : 'Just now';
        return (
          '<div class="notice-item">' +
            '<span class="notice-item-icon">📢</span>' +
            '<div><h4>' + escapeHtml(n.title) + '</h4>' +
            '<p>To: ' + escapeHtml(n.targetLabel) + ' (' + n.recipientUids.length + ') • ' + dateStr + ' • Read by ' + (n.readBy ? n.readBy.length : 0) + '</p></div>' +
          '</div>'
        );
      }).join('');
    });
  }

  function escapeHtml(str) {
    var div = document.createElement('div');
    div.textContent = str || '';
    return div.innerHTML;
  }
  function capitalize(str) {
    return str.charAt(0).toUpperCase() + str.slice(1);
  }

});
