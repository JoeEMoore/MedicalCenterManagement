-- =============================================================================
-- Seed — John Smith dual-case demo (Appendix E / F)
-- Password for all demo users: DemoPass123!
--
-- Story to explain:
--   PAT-0001 John Smith has TWO specialties at once:
--     DEN-001 (Dr Brown / Dentistry) + POD-001 (Dr Wilson / Podiatry)
--   Finance numbers for John:
--     Budget €500 · Estimate €340 · Actual €300 · Paid €250 · Outstanding €50
--     Specialist pay at 60%: PAY-001 €108, PAY-002 €72
-- Specialties DENTISTRY / PODIATRY are inserted by schema.sql (not here).
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. Users (login accounts / RBAC roles)
--    Rel: later linked as specialists, lock holders, finance actors, auditors
-- -----------------------------------------------------------------------------
INSERT INTO users (username, email, full_name, password_hash, role) VALUES
    ('receptionist', 'anna.lopez@mcms.local',    'Anna Lopez',        '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'ADMIN_RECEPTIONIST'),
    ('dr.brown',     'michael.brown@mcms.local', 'Dr. Michael Brown', '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'DENTIST'),
    ('dr.wilson',    'sarah.wilson@mcms.local',  'Dr. Sarah Wilson',  '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'PODIATRIST'),
    ('finance',      'marcus.vance@mcms.local',  'Marcus Vance',      '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'FINANCE_ACCOUNTANT'),
    ('sysadmin',     'clara.admin@mcms.local',   'Clara Admin',       '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'SYSTEM_ADMIN');


-- -----------------------------------------------------------------------------
-- 2. Specialists (clinician profiles)
--    Rel: specialists.user_id → users
--    Rel: specialists.specialty_id → specialties.code (DENTISTRY / PODIATRY)
-- -----------------------------------------------------------------------------
INSERT INTO specialists (user_id, specialty_id, license_number)
SELECT u.user_id, s.specialty_id, v.license
FROM (VALUES
    ('dr.brown',  'DENTISTRY', 'DEN-LIC-1042'),
    ('dr.wilson', 'PODIATRY',  'POD-LIC-2089')
) AS v(username, specialty_code, license)
JOIN users u ON u.username = v.username
JOIN specialties s ON s.code = v.specialty_code;


-- -----------------------------------------------------------------------------
-- 3. Patients
--    PAT-0001 = main demo (dual specialty). PAT-0002 / PAT-0003 = extras.
-- -----------------------------------------------------------------------------
INSERT INTO patients (patient_code, full_name, date_of_birth, phone, email, address, emergency_contact, medical_notes)
VALUES
    ('PAT-0001', 'John Smith',  '1985-05-15', '+34 600 000 000', 'john@example.com',
     'Madrid, Spain', 'Jane Smith / +34 600 000 001',
     'No known drug allergies. Mild penicillin sensitivity.'),
    ('PAT-0002', 'Mary Jones',  '1978-09-22', '+34 611 222 333', 'mary.jones@example.com',
     'Valencia, Spain', 'Thomas Jones / +34 611 222 334',
     'Type 2 diabetes; regular podiatry screening.'),
    ('PAT-0003', 'Peter White', '1992-03-08', '+34 622 444 555', 'peter.white@example.com',
     'Seville, Spain', 'Laura White / +34 622 444 556',
     'History of sports ankle sprain.');

SELECT setval('seq_patient_code', 3, true);


-- -----------------------------------------------------------------------------
-- 4. Cases (one patient can have many specialty cases)
--    Rel: cases.patient_id → patients
--    Rel: cases.specialty_id → specialties
--    Rel: cases.responsible_specialist_id → specialists
--    Rel: cases.finance_approved_by → users (finance) when approved
--    John Smith: DEN-001 + POD-001 (both COMPLETED + finance approved)
-- -----------------------------------------------------------------------------
INSERT INTO cases (
    case_code, patient_id, specialty_id, responsible_specialist_id, status,
    primary_diagnosis, finance_approved, finance_approved_by, finance_approved_at,
    opened_date, completed_date
)
SELECT v.case_code, p.patient_id, s.specialty_id, sp.specialist_id, v.status, v.diagnosis,
       v.fin_appr, CASE WHEN v.fin_appr THEN fu.user_id ELSE NULL END,
       CASE WHEN v.fin_appr THEN '2026-11-25T09:00:00Z'::timestamptz ELSE NULL END,
       v.opened::date, v.completed::date
FROM (VALUES
    ('DEN-001', 'PAT-0001', 'DENTISTRY', 'dr.brown',  'COMPLETED',   'Dental caries (teeth 16, 17)',     TRUE,  '2026-11-20', '2026-11-24'),
    ('POD-001', 'PAT-0001', 'PODIATRY',  'dr.wilson', 'COMPLETED',   'Plantar fasciitis (right foot)',  TRUE,  '2026-11-22', '2026-11-24'),
    ('POD-002', 'PAT-0002', 'PODIATRY',  'dr.wilson', 'IN_PROGRESS', 'Diabetic callus & metatarsalgia', FALSE, '2026-11-25', NULL),
    ('DEN-002', 'PAT-0003', 'DENTISTRY', 'dr.brown',  'IN_PROGRESS', 'Impacted wisdom tooth (48)',     FALSE, '2026-11-28', NULL)
) AS v(case_code, patient_code, specialty_code, username, status, diagnosis, fin_appr, opened, completed)
JOIN patients p ON p.patient_code = v.patient_code
JOIN specialties s ON s.code = v.specialty_code
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id
JOIN users fu ON fu.username = 'finance';


-- -----------------------------------------------------------------------------
-- 5. Clinical records (visit notes + specialty_data JSON)
--    Rel: clinical_records.case_id → cases
--    Dental JSON vs podiatry JSON shows specialty isolation in the UI
-- -----------------------------------------------------------------------------
INSERT INTO clinical_records (case_id, visit_date, observations, doctor_notes, progress_notes, specialty_data)
SELECT c.case_id, v.visit::date, v.obs, v.notes, v.progress, v.data::jsonb
FROM (VALUES
    ('DEN-001', '2026-11-20',
     'Two cavities on upper right molars (16, 17). Mild occlusal wear.',
     'Two restorations completed without complications.',
     'Session 1 of 2: restorations delivered; follow-up scheduled.',
     '{"affected_teeth_fdi":["16","17"],"treatment_type":"Dental restoration","radiograph_findings":"Bitewing shows dentin-level caries on 16 and 17.","periodontal_notes":"Probing depths 2-3 mm."}'),
    ('POD-001', '2026-11-22',
     'Heel pain worse on first morning steps. Tenderness over medial calcaneal tubercle.',
     'Physical therapy; patient progressed across two sessions.',
     'Session 2 of 3 planned: symptoms improved; third session not required.',
     '{"affected_area":"RIGHT_FOOT","treatment_type":"Physical therapy","gait_assessment":"Antalgic heel-strike on right","pressure_distribution":"Elevated heel peak pressure","mobility_assessment":"Reduced right ankle dorsiflexion"}')
) AS v(case_code, visit, obs, notes, progress, data)
JOIN cases c ON c.case_code = v.case_code;


-- -----------------------------------------------------------------------------
-- 6. Treatment plans (estimates)
--    Rel: treatment_plans.case_id → cases
--    DEN-001 €200 + POD-001 €140 = €340 estimated (Appendix E)
-- -----------------------------------------------------------------------------
INSERT INTO treatment_plans (case_id, summary, planned_sessions, estimated_cost, approval_status)
SELECT c.case_id, v.summary, v.sessions, v.est, 'APPROVED'
FROM (VALUES
    ('DEN-001', 'Exam/X-ray; two composite restorations (16, 17); follow-up', 2, 200.00),
    ('POD-001', 'Assessment; plantar fascia PT (planned 3 sessions); follow-up', 3, 140.00),
    ('POD-002', 'Callus debridement and offloading orthotics', 2, 150.00)
) AS v(case_code, summary, sessions, est)
JOIN cases c ON c.case_code = v.case_code;


-- -----------------------------------------------------------------------------
-- 7. Attachment metadata (sample X-ray note on DEN-001)
--    Rel: attachments.patient_id → patients
--    Rel: attachments.case_id → cases
--    Rel: attachments.uploaded_by → users (dr.brown)
-- -----------------------------------------------------------------------------
INSERT INTO attachments (patient_id, case_id, category, file_name, description, storage_key, uploaded_by)
SELECT p.patient_id, c.case_id, 'XRAY', 'dental-bitewing-16-17.txt',
       'Illustrative bitewing note for teeth 16 and 17', 'seed-den-001-bitewing.txt', u.user_id
FROM patients p, cases c, users u
WHERE p.patient_code = 'PAT-0001' AND c.case_code = 'DEN-001' AND u.username = 'dr.brown';


-- -----------------------------------------------------------------------------
-- 8. Budgets
--    Rel: budgets.patient_id → patients
--    Rel: budgets.case_id → cases (only when scope = CASE)
--    John: PATIENT €500 + CASE DEN €200 + CASE POD €140
-- -----------------------------------------------------------------------------
INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
SELECT p.patient_id, NULL, 'PATIENT', 500.00, 'John Smith overall budget (Appendix E)'
FROM patients p WHERE p.patient_code = 'PAT-0001';

INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
SELECT p.patient_id, c.case_id, 'CASE', v.amt, v.note
FROM (VALUES
    ('PAT-0001', 'DEN-001', 200.00, 'Dentistry case budget'),
    ('PAT-0001', 'POD-001', 140.00, 'Podiatry case budget')
) AS v(patient_code, case_code, amt, note)
JOIN patients p ON p.patient_code = v.patient_code
JOIN cases c ON c.case_code = v.case_code;

INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
SELECT p.patient_id, NULL, 'PATIENT', 300.00, 'Mary Jones care budget'
FROM patients p WHERE p.patient_code = 'PAT-0002';


-- -----------------------------------------------------------------------------
-- 9. Actual costs (ACTUAL transactions) with variance reasons
--    Rel: financial_transactions.patient_id → patients
--    Rel: financial_transactions.case_id → cases
--    Rel: created_by_user_id → users (treating specialist)
--    Actuals: €180 + €120 = €300
-- -----------------------------------------------------------------------------
INSERT INTO financial_transactions (patient_id, case_id, transaction_type, amount, variance_reason, transaction_date, notes, created_by_user_id)
SELECT p.patient_id, c.case_id, 'ACTUAL', v.amount, v.reason, v.ts::timestamptz, v.notes, u.user_id
FROM (VALUES
    ('PAT-0001', 'DEN-001', 180.00, 'Both restorations completed in one visit (−€20 vs estimate).', '2026-11-24T12:00:00Z', 'Dental exam, X-ray, restorations 16 & 17', 'dr.brown'),
    ('PAT-0001', 'POD-001', 120.00, 'Patient responded after two sessions instead of three (−€20).', '2026-11-24T13:00:00Z', 'Assessment + 2 PT sessions', 'dr.wilson')
) AS v(patient_code, case_code, amount, reason, ts, notes, username)
JOIN patients p ON p.patient_code = v.patient_code
JOIN cases c ON c.case_code = v.case_code
JOIN users u ON u.username = v.username;


-- -----------------------------------------------------------------------------
-- 10. Invoices (€300 total billed)
--     Rel: invoices.patient_id → patients
--     Rel: invoices.case_id → cases
--     Rel: invoices.created_by → users (finance)
-- -----------------------------------------------------------------------------
INSERT INTO invoices (invoice_number, patient_id, case_id, total_amount, status, issued_date, notes, created_by)
SELECT v.inv, p.patient_id, c.case_id, v.amt, v.status, '2026-11-24'::date, v.notes, fu.user_id
FROM (VALUES
    ('INV-2026-0001', 'PAT-0001', 'DEN-001', 180.00, 'PAID',           'Dentistry case DEN-001 final bill'),
    ('INV-2026-0002', 'PAT-0001', 'POD-001', 120.00, 'PARTIALLY_PAID', 'Podiatry case POD-001 final bill')
) AS v(inv, patient_code, case_code, amt, status, notes)
JOIN patients p ON p.patient_code = v.patient_code
JOIN cases c ON c.case_code = v.case_code
JOIN users fu ON fu.username = 'finance';

SELECT setval('seq_invoice_number', 2, true);


-- -----------------------------------------------------------------------------
-- 11. Patient payments (PAYMENT transactions)
--     Rel: → patients, cases, invoices, users(finance)
--     Paid €180 + €70 = €250 → outstanding €50 on POD invoice
-- -----------------------------------------------------------------------------
INSERT INTO financial_transactions (patient_id, case_id, invoice_id, transaction_type, amount, transaction_date, payment_method, notes, created_by_user_id)
SELECT p.patient_id, c.case_id, i.invoice_id, 'PAYMENT', v.amount, v.ts::timestamptz, v.method, v.notes, u.user_id
FROM (VALUES
    ('PAT-0001', 'DEN-001', 'INV-2026-0001', 180.00, '2026-11-24T16:00:00Z', 'CARD',          'Full settlement for DEN-001'),
    ('PAT-0001', 'POD-001', 'INV-2026-0002',  70.00, '2026-11-25T10:15:00Z', 'BANK_TRANSFER', 'Partial payment for POD-001 (€50 left)')
) AS v(patient_code, case_code, inv, amount, ts, method, notes)
JOIN patients p ON p.patient_code = v.patient_code
JOIN cases c ON c.case_code = v.case_code
JOIN invoices i ON i.invoice_number = v.inv
JOIN users u ON u.username = 'finance';


-- -----------------------------------------------------------------------------
-- 12. Specialist payments (60% of actuals — Appendix F)
--     Rel: specialist_payments.specialist_id → specialists
--     Rel: specialist_payments.case_id → cases
--     Rel: approved_by_user_id → users (finance)
--     PAY-001: 60% × €180 = €108 · PAY-002: 60% × €120 = €72
-- -----------------------------------------------------------------------------
INSERT INTO specialist_payments (
    payment_code, specialist_id, case_id, actual_basis, calculation_type, rate_percent,
    calculated_amount, status, calculated_at, approved_by_user_id, approved_at, payment_reference
)
SELECT v.pcode, sp.specialist_id, c.case_id, v.basis, 'PERCENTAGE', 60.00, v.calc, 'APPROVED',
       '2026-11-25T09:30:00Z'::timestamptz, fu.user_id, '2026-11-25T09:35:00Z'::timestamptz, v.pref
FROM (VALUES
    ('PAY-001', 'dr.brown',  'DEN-001', 180.00, 108.00, 'REF-BROWN-2026-001'),
    ('PAY-002', 'dr.wilson', 'POD-001', 120.00,  72.00, 'REF-WILSON-2026-001')
) AS v(pcode, username, case_code, basis, calc, pref)
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id
JOIN cases c ON c.case_code = v.case_code
JOIN users fu ON fu.username = 'finance';

SELECT setval('seq_payment_code', 2, true);


-- -----------------------------------------------------------------------------
-- 13. Appointments (+ mock reminder fields)
--     Rel: → patients, specialists, specialties, cases, users(receptionist)
--     APT-1005 is the slot used in the double-booking / overlap demo
-- -----------------------------------------------------------------------------
INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at, created_by_user_id
)
SELECT v.acode, p.patient_id, sp.specialist_id, s.specialty_id, c.case_id,
       v.start_at::timestamptz, v.mins, v.atype, v.status, v.notes,
       v.channel, 1440, v.rstatus, v.rsent::timestamptz, ru.user_id
FROM (VALUES
    ('APT-1001', 'PAT-0001', 'dr.brown',  'DENTISTRY', 'DEN-001', '2026-11-20T10:30:00Z', 45, 'Initial consultation',    'COMPLETED', 'Dental exam and bitewing', 'EMAIL', 'SENT',      '2026-11-19T10:30:00Z'),
    ('APT-1002', 'PAT-0001', 'dr.wilson', 'PODIATRY',  'POD-001', '2026-11-22T11:00:00Z', 45, 'Initial foot assessment', 'COMPLETED', 'Right heel pain eval',    'SMS',   'SENT',      '2026-11-21T11:00:00Z'),
    ('APT-1003', 'PAT-0001', 'dr.brown',  'DENTISTRY', 'DEN-001', '2026-12-10T09:00:00Z', 30, 'Follow-up check',         'CONFIRMED', 'Post-restoration checkup','EMAIL', 'SCHEDULED', NULL),
    ('APT-1004', 'PAT-0002', 'dr.wilson', 'PODIATRY',  'POD-002', '2026-12-10T10:30:00Z', 45, 'Podiatry follow-up',      'CONFIRMED', 'Orthotic fit evaluation', 'EMAIL', 'SCHEDULED', NULL),
    ('APT-1005', 'PAT-0003', 'dr.brown',  'DENTISTRY', 'DEN-002', '2026-12-10T11:30:00Z', 45, 'Wisdom tooth consult',    'PENDING',   'Evaluate tooth 48',       'EMAIL', 'SCHEDULED', NULL)
) AS v(acode, patient_code, username, specialty_code, case_code, start_at, mins, atype, status, notes, channel, rstatus, rsent)
JOIN patients p ON p.patient_code = v.patient_code
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id
JOIN specialties s ON s.code = v.specialty_code
JOIN cases c ON c.case_code = v.case_code
JOIN users ru ON ru.username = 'receptionist';

SELECT setval('seq_appointment_code', 1005, true);


-- -----------------------------------------------------------------------------
-- 14. Sample audit log rows (append-only; trigger blocks later UPDATE/DELETE)
--     Rel: audit_logs.actor_user_id → users
-- -----------------------------------------------------------------------------
INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
SELECT u.user_id, v.etype, v.eid, v.action, v.details::jsonb, v.reason
FROM (VALUES
    ('receptionist', 'PATIENT',            'PAT-0001', 'CREATE',            '{"name":"John Smith"}',       'Seed patient'),
    ('finance',      'CASE',               'DEN-001',  'APPROVE',           '{"finance_approved":true}',  'Seed finance approval'),
    ('finance',      'SPECIALIST_PAYMENT', 'PAY-001',  'CALCULATE_PAYMENT', '{"amount":108.00,"rate":60}', 'Seeded Appendix F payout'),
    ('finance',      'SPECIALIST_PAYMENT', 'PAY-002',  'CALCULATE_PAYMENT', '{"amount":72.00,"rate":60}',  'Seeded Appendix F payout')
) AS v(username, etype, eid, action, details, reason)
JOIN users u ON u.username = v.username;
