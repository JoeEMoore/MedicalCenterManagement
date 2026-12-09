-- =============================================================================
-- DEMO DATA (seed)
-- Password for every login: DemoPass123!
--
-- Main story: John Smith (PAT-0001) is treated by BOTH dentistry and podiatry.
-- Money to remember for John:
--   Budget 500 | Estimate 340 | Actual 300 | Paid 250 | Outstanding 50
--   Specialist pay at 60%: Brown 108, Wilson 72
--
-- Tip: we look up ids with small subqueries like
--   (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001')
-- so you do not need big JOIN blocks.
-- Specialties DENTISTRY / PODIATRY already exist from schema.sql.
-- =============================================================================


-- ---------------------------------------------------------------------------
-- 1. USERS = people who can log in
--    role decides what screens/buttons they are allowed to use
-- ---------------------------------------------------------------------------
INSERT INTO users (username, email, full_name, password_hash, role) VALUES
    ('receptionist', 'anna.lopez@mcms.local',    'Anna Lopez',        '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'ADMIN_RECEPTIONIST'),
    ('dr.brown',     'michael.brown@mcms.local', 'Dr. Michael Brown', '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'DENTIST'),
    ('dr.wilson',    'sarah.wilson@mcms.local',  'Dr. Sarah Wilson',  '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'PODIATRIST'),
    ('finance',      'marcus.vance@mcms.local',  'Marcus Vance',      '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'FINANCE_ACCOUNTANT'),
    ('sysadmin',     'clara.admin@mcms.local',   'Clara Admin',       '$2a$10$JfG91BVxnHU1dSI2e/u37OShmzKKw5RoViy.eS6apZ6Zyyish.J8W', 'SYSTEM_ADMIN');


-- ---------------------------------------------------------------------------
-- 2. SPECIALISTS = link a login user to one specialty
--    Brown → Dentistry, Wilson → Podiatry
-- ---------------------------------------------------------------------------
INSERT INTO specialists (user_id, specialty_id, license_number) VALUES
(
    (SELECT user_id FROM users WHERE username = 'dr.brown'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    'DEN-LIC-1042'
),
(
    (SELECT user_id FROM users WHERE username = 'dr.wilson'),
    (SELECT specialty_id FROM specialties WHERE code = 'PODIATRY'),
    'POD-LIC-2089'
);


-- ---------------------------------------------------------------------------
-- 3. PATIENTS = people receiving care
--    PAT-0001 John Smith is the dual-specialty demo patient
-- ---------------------------------------------------------------------------
INSERT INTO patients (patient_code, full_name, date_of_birth, phone, email, address, emergency_contact, medical_notes) VALUES
(
    'PAT-0001', 'John Smith', '1985-05-15', '+34 600 000 000', 'john@example.com',
    'Madrid, Spain', 'Jane Smith / +34 600 000 001',
    'No known drug allergies. Mild penicillin sensitivity.'
),
(
    'PAT-0002', 'Mary Jones', '1978-09-22', '+34 611 222 333', 'mary.jones@example.com',
    'Valencia, Spain', 'Thomas Jones / +34 611 222 334',
    'Type 2 diabetes; regular podiatry screening.'
),
(
    'PAT-0003', 'Peter White', '1992-03-08', '+34 622 444 555', 'peter.white@example.com',
    'Seville, Spain', 'Laura White / +34 622 444 556',
    'History of sports ankle sprain.'
);

-- Keep the auto patient-code counter in sync (next new patient would be PAT-0004)
SELECT setval('seq_patient_code', 3, true);


-- ---------------------------------------------------------------------------
-- 4. CASES = one treatment episode in one specialty
--    John has TWO cases at once: DEN-001 and POD-001
-- ---------------------------------------------------------------------------

-- Dentistry case for John (finished + finance approved)
INSERT INTO cases (
    case_code, patient_id, specialty_id, responsible_specialist_id,
    status, primary_diagnosis, finance_approved, finance_approved_by,
    finance_approved_at, opened_date, completed_date
) VALUES (
    'DEN-001',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    'COMPLETED',
    'Dental caries (teeth 16, 17)',
    TRUE,
    (SELECT user_id FROM users WHERE username = 'finance'),
    '2026-11-25T09:00:00Z',
    '2026-11-20',
    '2026-11-24'
);

-- Podiatry case for John (finished + finance approved)
INSERT INTO cases (
    case_code, patient_id, specialty_id, responsible_specialist_id,
    status, primary_diagnosis, finance_approved, finance_approved_by,
    finance_approved_at, opened_date, completed_date
) VALUES (
    'POD-001',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT specialty_id FROM specialties WHERE code = 'PODIATRY'),
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.wilson'),
    'COMPLETED',
    'Plantar fasciitis (right foot)',
    TRUE,
    (SELECT user_id FROM users WHERE username = 'finance'),
    '2026-11-25T09:00:00Z',
    '2026-11-22',
    '2026-11-24'
);

-- Extra open cases for other patients (used in appointment demos)
INSERT INTO cases (
    case_code, patient_id, specialty_id, responsible_specialist_id,
    status, primary_diagnosis, finance_approved, opened_date
) VALUES (
    'POD-002',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0002'),
    (SELECT specialty_id FROM specialties WHERE code = 'PODIATRY'),
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.wilson'),
    'IN_PROGRESS',
    'Diabetic callus & metatarsalgia',
    FALSE,
    '2026-11-25'
);

INSERT INTO cases (
    case_code, patient_id, specialty_id, responsible_specialist_id,
    status, primary_diagnosis, finance_approved, opened_date
) VALUES (
    'DEN-002',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0003'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    'IN_PROGRESS',
    'Impacted wisdom tooth (48)',
    FALSE,
    '2026-11-28'
);


-- ---------------------------------------------------------------------------
-- 5. CLINICAL RECORDS = visit notes for a case
--    specialty_data is JSON with dentistry OR podiatry fields
-- ---------------------------------------------------------------------------

-- Dental visit for DEN-001
INSERT INTO clinical_records (case_id, visit_date, observations, doctor_notes, progress_notes, specialty_data)
VALUES (
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    '2026-11-20',
    'Two cavities on upper right molars (16, 17). Mild occlusal wear.',
    'Two restorations completed without complications.',
    'Session 1 of 2: restorations delivered; follow-up scheduled.',
    '{"affected_teeth_fdi":["16","17"],"treatment_type":"Dental restoration","radiograph_findings":"Bitewing shows dentin-level caries on 16 and 17.","periodontal_notes":"Probing depths 2-3 mm."}'::jsonb
);

-- Podiatry visit for POD-001
INSERT INTO clinical_records (case_id, visit_date, observations, doctor_notes, progress_notes, specialty_data)
VALUES (
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    '2026-11-22',
    'Heel pain worse on first morning steps. Tenderness over medial calcaneal tubercle.',
    'Physical therapy; patient progressed across two sessions.',
    'Session 2 of 3 planned: symptoms improved; third session not required.',
    '{"affected_area":"RIGHT_FOOT","treatment_type":"Physical therapy","gait_assessment":"Antalgic heel-strike on right","pressure_distribution":"Elevated heel peak pressure","mobility_assessment":"Reduced right ankle dorsiflexion"}'::jsonb
);


-- ---------------------------------------------------------------------------
-- 6. TREATMENT PLANS = estimated cost before treatment
--    200 + 140 = 340 estimate for John
-- ---------------------------------------------------------------------------
INSERT INTO treatment_plans (case_id, summary, planned_sessions, estimated_cost, approval_status)
VALUES
(
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    'Exam/X-ray; two composite restorations (16, 17); follow-up',
    2, 200.00, 'APPROVED'
),
(
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    'Assessment; plantar fascia PT (planned 3 sessions); follow-up',
    3, 140.00, 'APPROVED'
),
(
    (SELECT case_id FROM cases WHERE case_code = 'POD-002'),
    'Callus debridement and offloading orthotics',
    2, 150.00, 'APPROVED'
);


-- ---------------------------------------------------------------------------
-- 7. ATTACHMENT = sample dental file note on John's DEN-001 case
-- ---------------------------------------------------------------------------
INSERT INTO attachments (patient_id, case_id, category, file_name, description, storage_key, uploaded_by)
VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    'XRAY',
    'dental-bitewing-16-17.txt',
    'Illustrative bitewing note for teeth 16 and 17',
    'seed-den-001-bitewing.txt',
    (SELECT user_id FROM users WHERE username = 'dr.brown')
);


-- ---------------------------------------------------------------------------
-- 8. BUDGETS = money allowed to spend
--    John overall 500, plus case budgets 200 and 140
-- ---------------------------------------------------------------------------
INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    NULL,
    'PATIENT',
    500.00,
    'John Smith overall budget (Appendix E)'
);

INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    'CASE',
    200.00,
    'Dentistry case budget'
);

INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    'CASE',
    140.00,
    'Podiatry case budget'
);

INSERT INTO budgets (patient_id, case_id, scope, approved_amount, notes)
VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0002'),
    NULL,
    'PATIENT',
    300.00,
    'Mary Jones care budget'
);


-- ---------------------------------------------------------------------------
-- 9. ACTUAL COSTS = what treatment really cost (type ACTUAL)
--    180 + 120 = 300 actual for John
-- ---------------------------------------------------------------------------
INSERT INTO financial_transactions (
    patient_id, case_id, transaction_type, amount, variance_reason,
    transaction_date, notes, created_by_user_id
) VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    'ACTUAL',
    180.00,
    'Both restorations completed in one visit (−€20 vs estimate).',
    '2026-11-24T12:00:00Z',
    'Dental exam, X-ray, restorations 16 & 17',
    (SELECT user_id FROM users WHERE username = 'dr.brown')
);

INSERT INTO financial_transactions (
    patient_id, case_id, transaction_type, amount, variance_reason,
    transaction_date, notes, created_by_user_id
) VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    'ACTUAL',
    120.00,
    'Patient responded after two sessions instead of three (−€20).',
    '2026-11-24T13:00:00Z',
    'Assessment + 2 PT sessions',
    (SELECT user_id FROM users WHERE username = 'dr.wilson')
);


-- ---------------------------------------------------------------------------
-- 10. INVOICES = bills sent to the patient
-- ---------------------------------------------------------------------------
INSERT INTO invoices (invoice_number, patient_id, case_id, total_amount, status, issued_date, notes, created_by)
VALUES (
    'INV-2026-0001',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    180.00,
    'PAID',
    '2026-11-24',
    'Dentistry case DEN-001 final bill',
    (SELECT user_id FROM users WHERE username = 'finance')
);

INSERT INTO invoices (invoice_number, patient_id, case_id, total_amount, status, issued_date, notes, created_by)
VALUES (
    'INV-2026-0002',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    120.00,
    'PARTIALLY_PAID',
    '2026-11-24',
    'Podiatry case POD-001 final bill',
    (SELECT user_id FROM users WHERE username = 'finance')
);

SELECT setval('seq_invoice_number', 2, true);


-- ---------------------------------------------------------------------------
-- 11. PATIENT PAYMENTS = money John paid (type PAYMENT)
--     180 + 70 = 250 paid → 50 still outstanding
-- ---------------------------------------------------------------------------
INSERT INTO financial_transactions (
    patient_id, case_id, invoice_id, transaction_type, amount,
    transaction_date, payment_method, notes, created_by_user_id
) VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    (SELECT invoice_id FROM invoices WHERE invoice_number = 'INV-2026-0001'),
    'PAYMENT',
    180.00,
    '2026-11-24T16:00:00Z',
    'CARD',
    'Full settlement for DEN-001',
    (SELECT user_id FROM users WHERE username = 'finance')
);

INSERT INTO financial_transactions (
    patient_id, case_id, invoice_id, transaction_type, amount,
    transaction_date, payment_method, notes, created_by_user_id
) VALUES (
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    (SELECT invoice_id FROM invoices WHERE invoice_number = 'INV-2026-0002'),
    'PAYMENT',
    70.00,
    '2026-11-25T10:15:00Z',
    'BANK_TRANSFER',
    'Partial payment for POD-001 (€50 left)',
    (SELECT user_id FROM users WHERE username = 'finance')
);


-- ---------------------------------------------------------------------------
-- 12. SPECIALIST PAYMENTS = clinic pays doctors 60% of actuals
--     Brown: 60% of 180 = 108
--     Wilson: 60% of 120 = 72
-- ---------------------------------------------------------------------------
INSERT INTO specialist_payments (
    payment_code, specialist_id, case_id, actual_basis, calculation_type,
    rate_percent, calculated_amount, status, calculated_at,
    approved_by_user_id, approved_at, payment_reference
) VALUES (
    'PAY-001',
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    180.00,
    'PERCENTAGE',
    60.00,
    108.00,
    'APPROVED',
    '2026-11-25T09:30:00Z',
    (SELECT user_id FROM users WHERE username = 'finance'),
    '2026-11-25T09:35:00Z',
    'REF-BROWN-2026-001'
);

INSERT INTO specialist_payments (
    payment_code, specialist_id, case_id, actual_basis, calculation_type,
    rate_percent, calculated_amount, status, calculated_at,
    approved_by_user_id, approved_at, payment_reference
) VALUES (
    'PAY-002',
    (SELECT specialist_id FROM specialists sp
       JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.wilson'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    120.00,
    'PERCENTAGE',
    60.00,
    72.00,
    'APPROVED',
    '2026-11-25T09:30:00Z',
    (SELECT user_id FROM users WHERE username = 'finance'),
    '2026-11-25T09:35:00Z',
    'REF-WILSON-2026-001'
);

SELECT setval('seq_payment_code', 2, true);


-- ---------------------------------------------------------------------------
-- 13. APPOINTMENTS = booked visits (+ reminder mock fields)
--     APT-1005 is the slot used to demo "no double booking"
-- ---------------------------------------------------------------------------
INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at,
    created_by_user_id
) VALUES (
    'APT-1001',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT specialist_id FROM specialists sp JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    '2026-11-20T10:30:00Z', 45, 'Initial consultation', 'COMPLETED',
    'Dental exam and bitewing', 'EMAIL', 1440, 'SENT', '2026-11-19T10:30:00Z',
    (SELECT user_id FROM users WHERE username = 'receptionist')
);

INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at,
    created_by_user_id
) VALUES (
    'APT-1002',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT specialist_id FROM specialists sp JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.wilson'),
    (SELECT specialty_id FROM specialties WHERE code = 'PODIATRY'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-001'),
    '2026-11-22T11:00:00Z', 45, 'Initial foot assessment', 'COMPLETED',
    'Right heel pain eval', 'SMS', 1440, 'SENT', '2026-11-21T11:00:00Z',
    (SELECT user_id FROM users WHERE username = 'receptionist')
);

INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at,
    created_by_user_id
) VALUES (
    'APT-1003',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0001'),
    (SELECT specialist_id FROM specialists sp JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-001'),
    '2026-12-10T09:00:00Z', 30, 'Follow-up check', 'CONFIRMED',
    'Post-restoration checkup', 'EMAIL', 1440, 'SCHEDULED', NULL,
    (SELECT user_id FROM users WHERE username = 'receptionist')
);

INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at,
    created_by_user_id
) VALUES (
    'APT-1004',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0002'),
    (SELECT specialist_id FROM specialists sp JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.wilson'),
    (SELECT specialty_id FROM specialties WHERE code = 'PODIATRY'),
    (SELECT case_id FROM cases WHERE case_code = 'POD-002'),
    '2026-12-10T10:30:00Z', 45, 'Podiatry follow-up', 'CONFIRMED',
    'Orthotic fit evaluation', 'EMAIL', 1440, 'SCHEDULED', NULL,
    (SELECT user_id FROM users WHERE username = 'receptionist')
);

-- This pending Brown slot is used when showing the double-booking trigger
INSERT INTO appointments (
    appointment_code, patient_id, specialist_id, specialty_id, case_id,
    scheduled_start, duration_minutes, appointment_type, status, notes,
    reminder_channel, reminder_lead_minutes, reminder_status, reminder_sent_at,
    created_by_user_id
) VALUES (
    'APT-1005',
    (SELECT patient_id FROM patients WHERE patient_code = 'PAT-0003'),
    (SELECT specialist_id FROM specialists sp JOIN users u ON u.user_id = sp.user_id WHERE u.username = 'dr.brown'),
    (SELECT specialty_id FROM specialties WHERE code = 'DENTISTRY'),
    (SELECT case_id FROM cases WHERE case_code = 'DEN-002'),
    '2026-12-10T11:30:00Z', 45, 'Wisdom tooth consult', 'PENDING',
    'Evaluate tooth 48', 'EMAIL', 1440, 'SCHEDULED', NULL,
    (SELECT user_id FROM users WHERE username = 'receptionist')
);

SELECT setval('seq_appointment_code', 1005, true);


-- ---------------------------------------------------------------------------
-- 14. AUDIT LOG samples (history that cannot be edited later — trigger)
-- ---------------------------------------------------------------------------
INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
VALUES (
    (SELECT user_id FROM users WHERE username = 'receptionist'),
    'PATIENT', 'PAT-0001', 'CREATE',
    '{"name":"John Smith"}'::jsonb,
    'Seed patient'
);

INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
VALUES (
    (SELECT user_id FROM users WHERE username = 'finance'),
    'CASE', 'DEN-001', 'APPROVE',
    '{"finance_approved":true}'::jsonb,
    'Seed finance approval'
);

INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
VALUES (
    (SELECT user_id FROM users WHERE username = 'finance'),
    'SPECIALIST_PAYMENT', 'PAY-001', 'CALCULATE_PAYMENT',
    '{"amount":108.00,"rate":60}'::jsonb,
    'Seeded Appendix F payout'
);

INSERT INTO audit_logs (actor_user_id, entity_type, entity_id, action, details, reason)
VALUES (
    (SELECT user_id FROM users WHERE username = 'finance'),
    'SPECIALIST_PAYMENT', 'PAY-002', 'CALCULATE_PAYMENT',
    '{"amount":72.00,"rate":60}'::jsonb,
    'Seeded Appendix F payout'
);
