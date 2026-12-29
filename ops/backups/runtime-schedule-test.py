import datetime as dt
import importlib.util
import re
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('schedule', Path(__file__).with_name('runtime-schedule.py'))
s = importlib.util.module_from_spec(spec)
spec.loader.exec_module(s)

class ScheduleTests(unittest.TestCase):
    def setUp(self):
        self.settings = dict(initialized=True, environment='acceptance', production_enabled=False,
            acceptance_schedule='daily', schedule_time='01:30', schedule_weekday=0, paused_until=None)
    def run_at(self, at, event='schedule', **changes):
        return s.decision(self.settings | changes, 'acceptance', event, dt.datetime.fromisoformat(at))
    def test_winter_and_summer(self):
        self.assertTrue(self.run_at('2026-11-06T23:30:00+00:00'))
        self.assertTrue(self.run_at('2026-07-06T22:30:00+00:00'))
    def test_delayed_and_weekly(self):
        self.assertTrue(self.run_at('2026-11-08T08:00:00+00:00', acceptance_schedule='weekly'))
        self.assertFalse(self.run_at('2026-11-10T08:00:00+00:00', acceptance_schedule='weekly'))
    def test_manual_during_pause(self):
        changes = dict(paused_until='2026-11-08T00:00:00+00:00', acceptance_schedule='off')
        self.assertFalse(self.run_at('2026-11-07T12:00:00+00:00', **changes))
        self.assertTrue(self.run_at('2026-11-07T12:00:00+00:00', event='workflow_dispatch', **changes))
    def test_pause_expires(self):
        self.assertTrue(self.run_at('2026-11-07T12:00:00+00:00', paused_until='2026-11-07T11:00:00+00:00'))
    def test_isolation(self):
        with self.assertRaises(ValueError): self.run_at('2026-11-07T12:00:00+00:00', environment='production')
        with self.assertRaises(ValueError): self.run_at('2026-11-07T12:00:00+00:00', initialized=False)
    def test_dst_gap(self):
        self.assertTrue(self.run_at('2026-04-23T22:45:00+00:00', schedule_time='00:30'))
    def test_restore_independent_of_pause(self):
        settings = self.settings | dict(environment='production', production_enabled=True,
            production_restore_schedule_enabled=True, paused_until='2027-01-01T00:00:00+00:00')
        self.assertTrue(s.decision(settings,'production','schedule',dt.datetime(2026,11,7,tzinfo=s.UTC),'restore_test'))

class FreshnessTests(unittest.TestCase):
    NOW = dt.datetime(2026, 11, 26, 5, tzinfo=s.UTC)
    def limit(self, label='acceptance', event='schedule', drill='', **changes):
        settings = dict(initialized=True, environment=label, production_enabled=label == 'production',
            acceptance_schedule='daily', schedule_time='01:30', schedule_weekday=0, paused_until=None) | changes
        return s.freshness_limit(settings, label, event, self.NOW, drill)
    def test_limit_follows_the_console_frequency(self):
        self.assertEqual(self.limit(), 26)
        self.assertEqual(self.limit(acceptance_schedule='weekly'), 194)
        self.assertEqual(self.limit('production'), 26)
        self.assertEqual(self.limit('production', acceptance_schedule='weekly'), 194)
    def test_scheduled_check_skips_what_the_console_switched_off(self):
        self.assertIsNone(self.limit(acceptance_schedule='off'))
        self.assertIsNone(self.limit(paused_until='2026-11-27T00:00:00+00:00'))
        self.assertEqual(self.limit(paused_until='2026-11-26T04:00:00Z'), 26)
    def test_inactive_production_is_never_watched(self):
        for event in ('schedule', 'workflow_dispatch'):
            self.assertIsNone(self.limit('production', event, production_enabled=False))
    def test_manual_check_runs_while_off_or_paused(self):
        self.assertEqual(self.limit(event='workflow_dispatch', acceptance_schedule='off'), 26)
        self.assertEqual(self.limit(event='workflow_dispatch', acceptance_schedule='weekly',
            paused_until='2026-11-27T00:00:00+00:00'), 194)
    def test_drill_only_lowers_a_manual_limit(self):
        self.assertEqual(self.limit(event='workflow_dispatch', drill='1'), 1)
        self.assertEqual(self.limit(event='workflow_dispatch', acceptance_schedule='weekly', drill='24'), 24)
        self.assertEqual(self.limit(drill='1'), 26)
        for bad in ('26', '999', '0', '01', '1h', '-1', ' 1'):
            with self.assertRaises(ValueError, msg=bad): self.limit(event='workflow_dispatch', drill=bad)
    def test_unreadable_settings_are_refused(self):
        with self.assertRaises(ValueError): self.limit(environment='production')
        with self.assertRaises(ValueError): self.limit(initialized=False)
        with self.assertRaises(ValueError): self.limit(acceptance_schedule='hourly')
        with self.assertRaises(ValueError): self.limit(event='push')

class TargetTests(unittest.TestCase):
    def test_answers_become_the_check_matrix(self):
        self.assertEqual(s.freshness_targets({'acceptance': '194', 'production': '26'}),
            [{'label': 'acceptance', 'max_age_hours': 194}, {'label': 'production', 'max_age_hours': 26}])
        self.assertEqual(s.freshness_targets({'acceptance': 'skip', 'production': 'skip'}), [])
    def test_no_answer_is_checked_strictly_instead_of_ignored(self):
        self.assertEqual(s.freshness_targets({'acceptance': 'skip', 'production': ''}),
            [{'label': 'production', 'max_age_hours': 26}])
        self.assertEqual(s.freshness_targets({'acceptance': 'nonsense'}),
            [{'label': 'acceptance', 'max_age_hours': 26}])

class AlreadyBackedUpTests(unittest.TestCase):
    """A scheduled firing after tonight's verified backup stops before it claims a ledger row."""
    SETTINGS = dict(initialized=True, environment='production', production_enabled=True,
        acceptance_schedule='daily', schedule_time='01:30', schedule_weekday=0, paused_until=None)
    SLOT = dt.date(2026, 12, 28)  # 01:30 Cairo = 23:30 UTC on the 27th
    def run_jobs(self, event='schedule', at='2026-12-27T23:47:51Z', end=None, coverage='success', label='production'):
        run = {'id': 7, 'event': event, 'head_branch': 'main'}
        jobs = [{'name': f'control ({label})', 'started_at': at, 'completed_at': end or at},
                {'name': f'backup ({label})', 'started_at': at, 'completed_at': end or at,
                 'steps': [{'name': 'Verify complete coverage', 'conclusion': coverage}]}]
        return run, jobs
    def covers(self, **changes):
        return s.run_covers_slot(*self.run_jobs(**changes), 'production', self.SETTINGS, self.SLOT)
    def test_verified_run_of_this_slot_counts(self):
        self.assertTrue(self.covers())
        self.assertTrue(self.covers(at='2026-12-28T09:00:00Z'))  # a late retry still belongs to the slot
        self.assertTrue(self.covers(event='workflow_dispatch', at='2026-12-28T11:25:02Z'))
    def test_failed_or_skipped_coverage_never_counts(self):
        for coverage in ('failure', 'skipped', 'cancelled', None):
            self.assertFalse(self.covers(coverage=coverage), coverage)
    def test_another_night_never_counts(self):
        self.assertFalse(self.covers(at='2026-12-27T22:52:00Z'))  # still the slot of the 27th
        self.assertFalse(self.covers(at='2026-12-28T23:55:00Z'))
        self.assertFalse(self.covers(at='2026-12-27T23:29:59Z', end='2026-12-27T23:30:02Z'))  # slot unclear: run again
        self.assertFalse(self.covers(event='workflow_dispatch', at='2026-12-28T22:30:00Z'))  # stored under the 29th
    def test_the_other_project_or_a_branch_never_counts(self):
        self.assertFalse(self.covers(label='acceptance'))
        run, jobs = self.run_jobs()
        self.assertFalse(s.run_covers_slot(run | {'head_branch': 'test'}, jobs, 'production', self.SETTINGS, self.SLOT))
        self.assertFalse(s.run_covers_slot(run, [], 'production', self.SETTINGS, self.SLOT))
    def test_history_is_searched_and_a_failure_to_read_it_means_back_up(self):
        run, jobs = self.run_jobs()
        def fetch(path):
            return {'jobs': jobs} if '/jobs' in path else {'workflow_runs': [run]}
        def broken(path): raise OSError('GitHub is down')
        self.assertTrue(s.already_backed_up(fetch, 'production', self.SETTINGS, self.SLOT))
        self.assertFalse(s.already_backed_up(lambda path: {'workflow_runs': []}, 'production', self.SETTINGS, self.SLOT))
        self.assertFalse(s.already_backed_up(broken, 'production', self.SETTINGS, self.SLOT))

class CronTests(unittest.TestCase):
    """The night firings must reach the default 01:30 Cairo slot in winter and in summer, with retries left."""
    def test_every_night_has_a_firing_soon_after_the_slot_and_two_retries(self):
        here = Path(__file__).resolve().parent
        folder = here / 'workflows' if (here / 'workflows').is_dir() else here.parent / '.github' / 'workflows'
        found = re.search(r'cron: "(\d+) ([\d,]+) \* \* \*"', (folder / 'daily-backup.yml').read_text(encoding='utf-8'))
        if not found: self.skipTest('inactive build: no schedule trigger')
        minute, hours = int(found[1]), [int(h) for h in found[2].split(',')]
        self.assertLessEqual(len(hours), 4)
        for day in ('2026-07-15', '2026-12-28', '2026-04-24', '2026-10-30'):
            date = dt.date.fromisoformat(day)
            slot = dt.datetime.combine(date, dt.time(1, 30), s.CAIRO).astimezone(s.UTC)
            firings = [dt.datetime.combine(date + dt.timedelta(days=d), dt.time(h, minute), s.UTC) for d in (-1, 0) for h in hours]
            after = sorted(f - slot for f in firings if dt.timedelta(0) <= f - slot <= dt.timedelta(hours=6))
            self.assertGreaterEqual(len(after), 3, day)
            self.assertLessEqual(after[0], dt.timedelta(minutes=15), day)

if __name__ == '__main__': unittest.main()
