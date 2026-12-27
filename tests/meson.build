tests = ['addressTest', 'boundingBoxTest', 'colorTest', 'downloadsTest', 'epafTest', 'osmNamesTest',
         'placeIconsTest', 'placeStoreTest', 'placeZoomTest', 'timeTest', 'translationsTest',
         'utilsTest', 'urisTest', 'wikipediaTest']

# these need a display
window_tests = ['headerButtonsTest', 'lowWindowTest', 'narrowSearchTest',
                'narrowWindowTest', 'navigationTest', 'navigatorTest', 'sheetTest',
                'undoTest', 'wideWindowTest', 'widthTest']

# suffix for source resources (so we get /org/gnome/Maps or
# /org/gnome/Maps/Devel, depending on the profile)
if (get_option('profile') == 'development')
	suffix = '/Devel'
else
	suffix = ''
endif

foreach test : tests + window_tests
  script_conf = configuration_data()
  script_conf.set('GJS', gjs.full_path())
  script_conf.set('PACKAGE_VERSION', version)
  script_conf.set('libdir', libdir)
  script_conf.set('prefix', prefix)
  script_conf.set('name', test)
  script_conf.set('suffix', suffix)
  configure_file(
    input: 'test.in',
    output: test,
    configuration: script_conf,
    install: false,
    install_dir: pkgdatadir
  )
endforeach

test_gresource = gnome.compile_resources(
  app_id + '.test',
  configure_file(
    input: 'org.gnome.Maps.test.gresource.xml.in',
    output: 'test.src.gresource.xml',
    configuration: {
      'suffix': suffix,
    }
  ),
  gresource_bundle: true,
  install: false,
  install_dir: meson.project_build_root(),
)

test_wrapper = configure_file(
  input: 'test-wrapper.sh.in',
  output: 'test-wrapper.sh',
  configuration: {
    'GJS': gjs.full_path(),
    'LIBMAPS_DIR': fs.parent(libmaps_typelib.full_path()),
  },
)

foreach test : tests
  test(test, test_wrapper,
       args: ['tests/@0@'.format(test),
              src_gresource,
              data_gresource,
              test_gresource],
       env:  ['LANG=en_US.utf8', 'LC_ALL=en_US.utf8']
  )
endforeach

xvfb_run = find_program('xvfb-run', required: false)
dbus_run_session = find_program('dbus-run-session', required: false)

if xvfb_run.found() and dbus_run_session.found()
  test_schemas = custom_target(
    'test-schemas',
    input: '../data/org.gnome.Maps.gschema.xml',
    output: 'gschemas.compiled',
    command: [find_program('glib-compile-schemas'), '--targetdir', '@OUTDIR@',
              meson.project_source_root() / 'data'],
    build_by_default: true,
  )

  # everything has to fit in German too
  foreach run : window_tests + ['widthTest de']
    test = run.split(' ')[0]
    test(run, xvfb_run,
         args: ['-a', '-s', '-screen 0 1280x1024x24', dbus_run_session, '--', 'sh',
                test_wrapper,
                'tests/@0@'.format(test),
                src_gresource,
                data_gresource,
                shields_gresource,
                test_gresource],
         depends: [test_schemas],
         # they wait for animations, side by side on a busy machine
         timeout: 300,
         env: {
           'LANG': run.endswith(' de') ? 'de_DE.utf8' : 'en_US.utf8',
           'LC_ALL': run.endswith(' de') ? 'de_DE.utf8' : 'en_US.utf8',
           'LANGUAGE': run.endswith(' de') ? 'de' : 'en',
           'MAPS_TEST_LOCALEDIR': meson.project_build_root() / 'po',
           'GDK_BACKEND': 'x11',
           'GSK_RENDERER': 'cairo',
           'GTK_A11Y': 'none',
           'GDK_DEBUG': 'no-portals',
           'GSETTINGS_BACKEND': 'memory',
           'GSETTINGS_SCHEMA_DIR': meson.current_build_dir(),
           'XDG_DATA_HOME': meson.current_build_dir() / run.underscorify() + '-data',
           'NO_AT_BRIDGE': '1',
         })
  endforeach
endif
