"""Prints what the emulator tests found, so that a failure can be understood from the build log alone."""
import glob, re, sys, xml.etree.ElementTree as X
for f in glob.glob('app/build/outputs/androidTest-results/connected/**/*.xml', recursive=True):
    for c in X.parse(f).getroot().iter('testcase'):
        bad = c.find('failure') if c.find('failure') is not None else c.find('error')
        print(f"{'FAILED' if bad is not None else 'passed'}  {c.get('name')}  {float(c.get('time') or 0):.0f} s")
        if bad is not None: print('\n'.join('    ' + l for l in (bad.text or '').split('\n')[:14]))
for f in glob.glob('app/build/outputs/connected_android_test_additional_output/**/notes.txt', recursive=True): print('\nNotes from the tests\n' + open(f, encoding='utf8').read())
for f in sorted(glob.glob('app/build/outputs/androidTest-results/connected/**/logcat-*.txt', recursive=True)):
    lines = [l for l in open(f, encoding='utf8', errors='replace') if re.search(r'FATAL|AndroidRuntime: (?!>|Using|Leaving|Calling|Shutting)|F DEBUG| E mpv|W mpv|vespereel.*(Exception|Error)|VespereelTest', l)]
    if lines: print('\n' + f.split('/')[-1] + '\n' + ''.join(lines[:12]))
