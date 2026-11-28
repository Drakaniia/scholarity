-- Synthetic public demo content. Keep IDs stable; do not overwrite live edits.
-- Apply only via the organizer seed wrapper after provisioning its fixture users.
INSERT INTO organizations (id, name, acronym, description) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1010', 'Demo Campus Guild', 'DCG', 'A fictional organization for the Scholarity demonstration.')
ON CONFLICT DO NOTHING;

INSERT INTO campus_locations (id, name, code, category, description, operating_hours, latitude, longitude, svg_x, svg_y) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1020', 'Demo Learning Commons', 'DEMO-COMMONS', 'library', 'An illustrative map pin, not a surveyed location.', 'Demo hours: 8:00 AM–5:00 PM', 7.8594, 125.0527, 585, 520),
  ('de06ccbd-5201-417d-8a29-c7963eae1021', 'Demo Assembly Hall', 'DEMO-HALL', 'administrative', 'An illustrative meeting point for the presentation.', 'Demo hours: event-based', 7.8601, 125.0518, 500, 470)
ON CONFLICT DO NOTHING;

INSERT INTO university_information (id, slug, title, section, content, sort_order) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1030', 'demo-campus-story', 'A sample campus story', 'history', 'This fictional listing demonstrates the campus history section. It is not an official university record.', 1),
  ('de06ccbd-5201-417d-8a29-c7963eae1031', 'demo-campus-traditions', 'Welcome week', 'traditions', 'In this sample, student clubs host a welcome week for new classmates.', 1),
  ('de06ccbd-5201-417d-8a29-c7963eae1032', 'demo-campus-culture', 'Learning together', 'culture', 'This sample page highlights peer learning and student organizations.', 1),
  ('de06ccbd-5201-417d-8a29-c7963eae1033', 'demo-campus-map', 'Getting around', 'geography', 'The map uses illustrative pins for this demonstration. Do not use it for navigation.', 1)
ON CONFLICT DO NOTHING;

INSERT INTO announcements (id, author_id, title, body, category, publishing_authority, pinned, status, published_at) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1040', 'bca28145-2d60-40a5-8f03-187335c29a01', 'Welcome to the Scholarity demo', 'Browse sample campus updates, events, and discussions. Use organizer-issued test accounts for protected features. Do not submit real student data or documents.', 'academic', 'Demo Organizer', 1, 'published', strftime('%Y-%m-%dT%H:%M:%fZ','now'))
ON CONFLICT (id) DO NOTHING;

-- First event starts inside the 24-hour reminder window on fresh seed; its time
-- is intentionally not moved by ordinary seed reruns.
INSERT INTO events (id, author_id, campus_location_id, title, description, category, venue, starts_at, ends_at, status) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1050', 'bca28145-2d60-40a5-8f03-187335c29a01', (SELECT id FROM campus_locations WHERE id = 'de06ccbd-5201-417d-8a29-c7963eae1020'), 'Demo showcase: explore Scholarity', 'A fictional event for rehearsing the calendar and in-app reminders.', 'academic', 'Demo Learning Commons', strftime('%Y-%m-%dT%H:%M:%fZ','now','+4 hours'), strftime('%Y-%m-%dT%H:%M:%fZ','now','+5 hours'), 'published'),
  ('de06ccbd-5201-417d-8a29-c7963eae1051', 'bca28145-2d60-40a5-8f03-187335c29a01', (SELECT id FROM campus_locations WHERE id = 'de06ccbd-5201-417d-8a29-c7963eae1021'), 'Demo clubs meetup', 'A fictional sample of a student organization event.', 'organization', 'Demo Assembly Hall', strftime('%Y-%m-%dT%H:%M:%fZ','now','+3 days'), strftime('%Y-%m-%dT%H:%M:%fZ','now','+3 days','+1 hour'), 'published')
ON CONFLICT (id) DO NOTHING;

INSERT INTO posts (id, author_id, title, body, category) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1060', 'bca28145-2d60-40a5-8f03-187335c29a02', 'Demo study group', 'If you were running a study group, what would help new classmates feel welcome?', 'academics')
ON CONFLICT (id) DO NOTHING;

INSERT INTO debates (id, creator_id, topic, description, category) VALUES
  ('de06ccbd-5201-417d-8a29-c7963eae1070', 'bca28145-2d60-40a5-8f03-187335c29a03', 'Should study rooms allow group bookings?', 'A fictional topic for testing StuDebate. Consider access for individual students and groups.', 'campus_policy')
ON CONFLICT (id) DO NOTHING;
