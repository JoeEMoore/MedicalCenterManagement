-- =============================================================================
-- Seed data — John Smith dual-case scenario (Appendix E / F numbers)
-- Password for all demo users: DemoPass123!
-- =============================================================================

-- Demo users (bcrypt hash of DemoPass123!)
INSERT INTO users (username, email, full_name, password_hash, role) VALUES
    ('receptionist', 'anna.lopez@mcms.local',    'Anna Lopez',        '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'ADMIN_RECEPTIONIST'),
    ('dr.brown',     'michael.brown@mcms.local', 'Dr. Michael Brown', '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'DENTIST'),
    ('dr.wilson',    'sarah.wilson@mcms.local',  'Dr. Sarah Wilson',  '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'PODIATRIST'),
    ('finance',      'marcus.vance@mcms.local',  'Marcus Vance',      '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'FINANCE_ACCOUNTANT'),
    ('sysadmin',     'clara.admin@mcms.local',   'Clara Admin',       '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'SYSTEM_ADMIN');

INSERT INTO specialists (user_id, specialty_id, license_number)
SELECT u.user_id, s.specialty_id, v.license
FROM (VALUES
    ('dr.brown',  'DENTISTRY', 'DEN-LIC-1042'),
    ('dr.wilson', 'PODIATRY',  'POD-LIC-2089')
) AS v(username, specialty_code, license)
JOIN users u ON u.username = v.username
JOIN specialties s ON s.code = v.specialty_code;

-- Patients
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

-- John Smith cases DEN-001 + POD-001 (COMPLETED); Mary Jones POD-002 for live work
INSERT INTO cases (case_code, patient_id, specialty_id, responsible_specialist_id, status, primary_diagnosis, opened_date, completed_date)
SELECT v.case_code, p.patient_id, s.specialty_id, sp.specialist_id, v.status, v.diagnosis, v.opened::date, v.completed::date
FROM (VALUES
    ('DEN-001', 'PAT-0001', 'DENTISTRY', 'dr.brown',  'COMPLETED', 'Dental caries (teeth 16, 17)',     '2026-11-20', '2026-11-24'),
    ('POD-001', 'PAT-0001', 'PODIATRY',  'dr.wilson', 'COMPLETED', 'Plantar fasciitis (right foot)',  '2026-11-22', '2026-11-24'),
    ('POD-002', 'PAT-0002', 'PODIATRY',  'dr.wilson', 'IN_PROGRESS', 'Diabetic callus & metatarsalgia','2026-11-25', NULL),
    ('DEN-002', 'PAT-0003', 'DENTISTRY', 'dr.brown',  'IN_PROGRESS', 'Impacted wisdom tooth (48)',    '2026-11-28', NULL)
) AS v(case_code, patient_code, specialty_code, username, status, diagnosis, opened, completed)
JOIN patients p ON p.patient_code = v.patient_code
JOIN specialties s ON s.code = v.specialty_code
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id;

-- Clinical records with specialty_data JSON (dental + podiatry fields)
INSERT INTO clinical_records (case_id, visit_date, observations, doctor_notes, specialty_data)
SELECT c.case_id, v.visit::date, v.obs, v.notes, v.data::jsonb
FROM (VALUES
    ('DEN-001', '2026-11-20',
     'Two cavities on upper right molars (16, 17). Mild occlusal wear.',
     'Two restorations completed without complications.',
     '{"affected_teeth_fdi":["16","17"],"treatment_type":"Dental restoration","radiograph_findings":"Bitewing shows dentin-level caries on 16 and 17.","periodontal_notes":"Probing depths 2-3 mm."}'),
    ('POD-001', '2026-11-22',
     'Heel pain worse on first morning steps. Tenderness over medial calcaneal tubercle.',
     'Physical therapy; patient progressed across two sessions.',
     '{"affected_area":"RIGHT_FOOT","treatment_type":"Physical therapy","gait_assessment":"Antalgic heel-strike on right","pressure_distribution":"Elevated heel peak pressure","mobility_assessment":"Reduced right ankle dorsiflexion"}')
) AS v(case_code, visit, obs, notes, data)
JOIN cases c ON c.case_code = v.case_code;

-- Treatment plan estimates (DEN €200, POD €140)
INSERT INTO treatment_plans (case_id, summary, estimated_cost, approval_status)
SELECT c.case_id, v.summary, v.est, 'APPROVED'
FROM (VALUES
    ('DEN-001', 'Exam/X-ray; two composite restorations (16, 17); follow-up', 200.00),
    ('POD-001', 'Assessment; plantar fascia PT (planned 3 sessions); follow-up', 140.00),
    ('POD-002', 'Callus debridement and offloading orthotics', 150.00)
) AS v(case_code, summary, est)
JOIN cases c ON c.case_code = v.case_code;

-- Budgets (John Smith patient €500; case budgets €200 / €140)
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

-- Actual costs + payments (Appendix E: actual €300, paid €250, outstanding €50)
INSERT INTO financial_transactions (patient_id, case_id, transaction_type, amount, transaction_date, payment_method, notes, created_by_user_id)
SELECT p.patient_id, c.case_id, v.ttype, v.amount, v.ts::timestamptz, v.method, v.notes, u.user_id
FROM (VALUES
    ('PAT-0001', 'DEN-001', 'ACTUAL',  180.00, '2026-11-24T12:00:00Z', NULL,            'Dental exam, X-ray, restorations 16 & 17', 'dr.brown'),
    ('PAT-0001', 'POD-001', 'ACTUAL',  120.00, '2026-11-24T13:00:00Z', NULL,            'Assessment + 2 PT sessions',               'dr.wilson'),
    ('PAT-0001', 'DEN-001', 'PAYMENT', 180.00, '2026-11-24T16:00:00Z', 'CARD',          'Full settlement for DEN-001',             'finance'),
    ('PAT-0001', 'POD-001', 'PAYMENT',  70.00, '2026-11-25T10:15:00Z', 'BANK_TRANSFER', 'Partial payment for POD-001 (€50 left)',  'finance')
) AS v(patient_code, case_code, ttype, amount, ts, method, notes, username)
JOIN patients p ON p.patient_code = v.patient_code
JOIN cases c ON c.case_code = v.case_code
JOIN users u ON u.username = v.username;

-- Specialist payments at 60%: €108 and €72
INSERT INTO specialist_payments (payment_code, specialist_id, case_id, actual_basis, rate_percent, calculated_amount, status)
SELECT v.pcode, sp.specialist_id, c.case_id, v.basis, 60.00, v.calc, 'APPROVED'
FROM (VALUES
    ('PAY-001', 'dr.brown',  'DEN-001', 180.00, 108.00),
    ('PAY-002', 'dr.wilson', 'POD-001', 120.00,  72.00)
) AS v(pcode, username, case_code, basis, calc)
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id
JOIN cases c ON c.case_code = v.case_code;

SELECT setval('seq_payment_code', 2, true);

-- Appointments + mock reminders
INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_status, reminder_sent_at, created_by_user_id
)
SELECT v.acode, p.patient_id, sp.specialist_id, c.case_id,
       v.start_at::timestamptz, v.mins, v.atype, v.status, v.notes,
       v.channel, v.rstatus, v.rsent::timestamptz, ru.user_id
FROM (VALUES
    ('APT-1001', 'PAT-0001', 'dr.brown',  'DEN-001', '2026-11-20T10:30:00Z', 45, 'Initial consultation',    'COMPLETED', 'Dental exam and bitewing', 'EMAIL', 'SENT',      '2026-11-19T10:30:00Z'),
    ('APT-1002', 'PAT-0001', 'dr.wilson', 'POD-001', '2026-11-22T11:00:00Z', 45, 'Initial foot assessment', 'COMPLETED', 'Right heel pain eval',    'SMS',   'SENT',      '2026-11-21T11:00:00Z'),
    ('APT-1003', 'PAT-0001', 'dr.brown',  'DEN-001', '2026-12-10T09:00:00Z', 30, 'Follow-up check',         'CONFIRMED', 'Post-restoration checkup','EMAIL', 'SCHEDULED', NULL),
    ('APT-1004', 'PAT-0002', 'dr.wilson', 'POD-002', '2026-12-10T10:30:00Z', 45, 'Podiatry follow-up',      'CONFIRMED', 'Orthotic fit evaluation', 'EMAIL', 'SCHEDULED', NULL),
    ('APT-1005', 'PAT-0003', 'dr.brown',  'DEN-002', '2026-12-10T11:30:00Z', 45, 'Wisdom tooth consult',    'PENDING',   'Evaluate tooth 48',       'EMAIL', 'SCHEDULED', NULL)
) AS v(acode, patient_code, username, case_code, start_at, mins, atype, status, notes, channel, rstatus, rsent)
JOIN patients p ON p.patient_code = v.patient_code
JOIN users u ON u.username = v.username
JOIN specialists sp ON sp.user_id = u.user_id
JOIN cases c ON c.case_code = v.case_code
JOIN users ru ON ru.username = 'receptionist';

SELECT setval('seq_appointment_code', 1005, true);

-- Audit trail samples
INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
SELECT u.user_id, v.etype, v.eid, v.action, v.details::jsonb, v.reason
FROM (VALUES
    ('receptionist', 'PATIENT',             'PAT-0001', 'CREATE',             '{"name":"John Smith"}',              'Seed patient'),
    ('finance',      'SPECIALIST_PAYMENT',  'PAY-001',  'CALCULATE_PAYMENT',  '{"amount":108.00,"rate":60}',        'Seeded Appendix F payout'),
    ('finance',      'SPECIALIST_PAYMENT',  'PAY-002',  'CALCULATE_PAYMENT',  '{"amount":72.00,"rate":60}',         'Seeded Appendix F payout')
) AS v(username, etype, eid, action, details, reason)
JOIN users u ON u.username = v.username;
