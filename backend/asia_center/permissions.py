"""Permission model: the catalogue, role resolution, and change-set analysis."""
PERMISSIONS = {
    "data.view",
    "audit.view",
    "system.view",
    "ai.use",
    "courses.manage",
    "courses.read", "courses.edit", "courses.delete",
    "allocations.manage",
    "allocations.read", "allocations.edit", "allocations.delete",
    "students.manage",
    "students.read", "students.edit", "students.delete",
    "attendance.manage",
    "attendance.read", "attendance.edit", "attendance.delete",
    "payments.manage",
    "payments.read", "payments.edit", "payments.delete",
    "workspace.manage",
    "workspace.read", "workspace.edit", "workspace.delete",
    "expenses.manage",
    "expenses.read", "expenses.edit", "expenses.delete",
    "closing.manage",
    "closing.read", "closing.edit", "closing.delete",
    "backups.manage",
    "backups.read", "backups.edit", "backups.delete",
    "users.manage",
    "users.read", "users.edit", "users.delete",
}
ROLE_MODULES = (
    "courses", "allocations", "students", "attendance", "payments",
    "workspace", "expenses", "closing", "backups", "users",
)
DATA_VIEW_REQUIRED_MODULES = {
    "courses", "students", "attendance", "payments", "workspace", "expenses", "closing",
}
ALL_PERMISSIONS = sorted(PERMISSIONS)


def role_permissions(store, user):
    role = next((item for item in store["roles"] if item["id"] == user["roleId"]), None)
    granted_permissions = set(role["permissions"]) if role else set()
    permissions = granted_permissions.copy()
    if "users.view" in granted_permissions or "users.manage" in granted_permissions:
        permissions.add("audit.view")  # the change log is an administrator-level view
        permissions.add("system.view")  # server, storage and usage analytics are administrator-level too
        permissions.add("ai.use")      # so is sending center data to a third-party AI provider
    for module in ROLE_MODULES:
        legacy = f"{module}.manage"
        if legacy in permissions:
            permissions.update((f"{module}.read", f"{module}.edit", f"{module}.delete"))
        if f"{module}.read" in permissions:
            permissions.add(f"{module}.view")
        if f"{module}.edit" in permissions:
            permissions.update((f"{module}.view", legacy))
        if f"{module}.delete" in permissions:
            permissions.update((f"{module}.view", f"{module}.edit", legacy))
    if "courses.manage" in granted_permissions:
        permissions.update((
            "allocations.manage", "allocations.view", "allocations.edit", "allocations.delete",
        ))
    return permissions


def data_change_permissions(old, new):
    required = set()

    for field, permission in (
        ("allocations", "allocations.manage"),
        ("rooms", "allocations.manage"),
        ("roomColors", "allocations.manage"),
        ("dailyPayments", "payments.manage"),
        ("workspace", "workspace.manage"),
        ("expenses", "expenses.manage"),
        ("expenseCategories", "expenses.manage"),
        ("owners", "closing.manage"),
        ("closings", "closing.manage"),
    ):
        if old.get(field, []) != new.get(field, []):
            required.add(permission)

    old_courses = old.get("courses", [])
    new_courses = new.get("courses", [])
    if len(old_courses) != len(new_courses):
        required.add("courses.manage")
    for index in range(max(len(old_courses), len(new_courses))):
        previous = old_courses[index] if index < len(old_courses) else None
        current = new_courses[index] if index < len(new_courses) else None
        if previous is None or current is None:
            required.add("courses.manage")
            course = previous or current
            if course and course.get("students"):
                required.update(("students.manage", "attendance.manage"))
                if any(
                    student.get("paid") or any(
                        session.get("paid50") for session in student.get("sessions", [])
                    )
                    for student in course["students"]
                ):
                    required.add("payments.manage")
            continue

        for field in ("name", "professor", "fee", "instructorPercentage"):
            if previous.get(field) != current.get(field):
                required.add("courses.manage")
        course_known = {"id", "name", "professor", "fee", "instructorPercentage", "students"}
        if (set(previous) - course_known != set(current) - course_known or
                any(previous.get(key) != current.get(key) for key in (set(previous) & set(current)) - course_known)):
            required.add("users.manage")

        old_students = previous.get("students", [])
        new_students = current.get("students", [])
        if len(old_students) != len(new_students):
            required.add("students.manage")
        for student_index in range(max(len(old_students), len(new_students))):
            old_student = old_students[student_index] if student_index < len(old_students) else None
            new_student = new_students[student_index] if student_index < len(new_students) else None
            if old_student is None or new_student is None:
                required.add("students.manage")
                student = old_student or new_student
                if student and student.get("sessions"):
                    required.add("attendance.manage")
                if student and student.get("paid"):
                    required.add("payments.manage")
                continue
            for field in ("name", "phone", "fee"):
                if old_student.get(field) != new_student.get(field):
                    required.add("students.manage")
            student_known = {"id", "name", "phone", "fee", "paid", "sessions"}
            if (set(old_student) - student_known != set(new_student) - student_known or
                    any(old_student.get(key) != new_student.get(key) for key in (set(old_student) & set(new_student)) - student_known)):
                required.add("users.manage")
            if old_student.get("paid") != new_student.get("paid"):
                required.add("payments.manage")
            old_sessions = old_student.get("sessions", [])
            new_sessions = new_student.get("sessions", [])
            if old_sessions != new_sessions:
                required.add("attendance.manage")
                for session_index in range(max(len(old_sessions), len(new_sessions))):
                    old_session = old_sessions[session_index] if session_index < len(old_sessions) else None
                    new_session = new_sessions[session_index] if session_index < len(new_sessions) else None
                    if old_session is None or new_session is None:
                        if (old_session or new_session or {}).get("paid50"):
                            required.add("payments.manage")
                    elif (old_session.get("paid50") != new_session.get("paid50") or
                          old_session.get("paid50Method") != new_session.get("paid50Method")):
                        required.add("payments.manage")

    known_fields = {
        "courses", "allocations", "rooms", "roomColors", "dailyPayments",
        "workspace", "expenses", "expenseCategories", "owners", "closings",
    }
    if (set(old) - known_fields != set(new) - known_fields or
            any(old.get(key) != new.get(key) for key in set(old) - known_fields)):
        required.add("users.manage")
    return required


def _moved_student_ids(old, new):
    """Ids of students that changed course without losing attendance or money."""
    new_students = {
        st["id"]: st for c in new.get("courses", []) if isinstance(c, dict)
        for st in c.get("students", []) if isinstance(st, dict) and st.get("id")
    }
    moved = set()
    for course in old.get("courses", []):
        if not isinstance(course, dict):
            continue
        for student in course.get("students", []):
            if not isinstance(student, dict) or student.get("id") not in new_students:
                continue
            after = new_students[student["id"]]
            kept_dates = {x.get("date") for x in after.get("sessions", []) if isinstance(x, dict)}
            lost_session = any(isinstance(x, dict) and x.get("date") not in kept_dates
                               for x in student.get("sessions", []))
            lost_money = (isinstance(student.get("paid"), (int, float)) and isinstance(after.get("paid"), (int, float))
                          and after["paid"] < student["paid"])
            if not lost_session and not lost_money:
                moved.add(student["id"])
    return moved


def data_delete_permissions(old, new):
    required = set()
    moved_ids = _moved_student_ids(old, new)
    for field, permission in (
        ("allocations", "allocations.delete"),
        ("rooms", "allocations.delete"),
        ("dailyPayments", "payments.delete"),
        ("workspace", "workspace.delete"),
        ("expenses", "expenses.delete"),
        ("expenseCategories", "expenses.delete"),
        ("owners", "closing.delete"),
        ("closings", "closing.delete"),
    ):
        if len(old.get(field, [])) > len(new.get(field, [])):
            required.add(permission)

    old_courses = old.get("courses", [])
    new_courses = new.get("courses", [])
    if len(old_courses) > len(new_courses):
        required.add("courses.delete")
    new_courses_by_name = {
        course.get("name"): course for course in new_courses if isinstance(course, dict)
    }
    for old_course in old_courses:
        if not isinstance(old_course, dict):
            continue
        new_course = new_courses_by_name.get(old_course.get("name"))
        if new_course is None:
            students = old_course.get("students", [])
            if students:
                required.add("students.delete")
            for student in students:
                if student.get("sessions"):
                    required.add("attendance.delete")
                if student.get("paid") or any(
                    session.get("paid50") for session in student.get("sessions", [])
                ):
                    required.add("payments.delete")
            continue
        old_students = [x for x in old_course.get("students", []) if x.get("id") not in moved_ids]
        new_students = new_course.get("students", [])
        if len(old_students) > len([x for x in new_students if x.get("id") not in moved_ids]):
            required.add("students.delete")
        new_students_by_key = {
            (student.get("name"), student.get("phone", "")): student
            for student in new_students if isinstance(student, dict)
        }
        for old_student in old_students:
            if not isinstance(old_student, dict):
                continue
            new_student = new_students_by_key.get(
                (old_student.get("name"), old_student.get("phone", ""))
            )
            if new_student is None:
                required.add("students.delete")
                if old_student.get("sessions"):
                    required.add("attendance.delete")
                if old_student.get("paid") or any(
                    session.get("paid50") for session in old_student.get("sessions", [])
                ):
                    required.add("payments.delete")
                continue
            old_paid = old_student.get("paid", 0)
            new_paid = new_student.get("paid", 0)
            if (isinstance(old_paid, (int, float)) and not isinstance(old_paid, bool) and
                    isinstance(new_paid, (int, float)) and not isinstance(new_paid, bool) and
                    new_paid < old_paid):
                required.add("payments.delete")
            old_sessions = old_student.get("sessions", [])
            new_sessions = new_student.get("sessions", [])
            new_sessions_by_date = {
                session.get("date"): session for session in new_sessions
                if isinstance(session, dict)
            }
            if any(
                session.get("date") not in new_sessions_by_date
                for session in old_sessions if isinstance(session, dict)
            ):
                required.add("attendance.delete")
                if any(session.get("paid50") for session in old_sessions if isinstance(session, dict)):
                    required.add("payments.delete")
            for old_session in old_sessions:
                if not isinstance(old_session, dict):
                    continue
                new_session = new_sessions_by_date.get(old_session.get("date"))
                if old_session.get("paid50") and (
                    not new_session or not new_session.get("paid50")
                ):
                    required.add("payments.delete")
    return required
