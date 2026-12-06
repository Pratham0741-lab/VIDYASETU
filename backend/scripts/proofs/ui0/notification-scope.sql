-- UI Stage 0: an institute officer (INO) is notified only about its own institution's
-- applications. Counts the notifications each INO account received about applications
-- of another institution (should be 0 for anything sent by the new code), and about its
-- own (for comparison). Read only.
SELECT count(*) FILTER (WHERE a.institution_code IS DISTINCT FROM o.institution_code) AS ino_other_institution,
       count(*) FILTER (WHERE a.institution_code = o.institution_code)               AS ino_own_institution
  FROM notifications n
  JOIN officers o ON o.user_id = n.recipient_account_id
  JOIN roles r ON r.id = o.role_id AND r.name = 'INSTITUTE_NODAL_OFFICER'
  JOIN applications a ON a.id = n.application_id;
