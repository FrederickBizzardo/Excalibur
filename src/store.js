// Excalibur Store: IntelliSense packs for frameworks and libraries, plus switchable editor extensions.
// Installing a pack adds its completions (and real type definitions where they exist) to the languages it targets.
(function () {
  const EX = (window.EX = window.EX || {});
  const view = document.getElementById('viewStore');
  if (!view) return;
  const KEY = 'ex.store.installed';

  /* ------------------------------------------------------------------ catalog
     c: [label, snippet, doc]  (snippets use Monaco's ${1:placeholder} syntax) */
  const JSTS = ['javascript', 'typescript'];
  const PACKS = [
    { id: 'react', icon: 'react.svg', mono: true, file: { javascript: ['javascript', 'jsx'], typescript: ['typescript', 'tsx'] }, name: 'React', cat: 'JavaScript', langs: JSTS, color: '#61DAFB', blurb: 'Hooks, components and JSX helpers.',
      types: [['@types/react@18', 'index.d.ts', 'node_modules/@types/react/index.d.ts'], ['csstype@3', 'index.d.ts', 'node_modules/csstype/index.d.ts'], ['@types/prop-types@15', 'index.d.ts', 'node_modules/@types/prop-types/index.d.ts']],
      c: [['useState', 'const [${1:state}, set${2:State}] = useState(${3:initial});', 'State hook'], ['useEffect', 'useEffect(() => {\n\t${1}\n\treturn () => {};\n}, [${2}]);', 'Side effect'], ['useMemo', 'const ${1:value} = useMemo(() => ${2}, [${3}]);', 'Memoised value'], ['useCallback', 'const ${1:fn} = useCallback((${2}) => {\n\t${3}\n}, [${4}]);', 'Memoised callback'], ['useRef', 'const ${1:ref} = useRef(${2:null});', 'Ref'], ['useContext', 'const ${1:value} = useContext(${2:Context});', 'Context'], ['useReducer', 'const [${1:state}, ${2:dispatch}] = useReducer(${3:reducer}, ${4:initial});', 'Reducer'], ['useLayoutEffect', 'useLayoutEffect(() => {\n\t${1}\n}, [${2}]);', 'Layout effect'], ['createContext', 'const ${1:Name}Context = createContext(${2:null});', 'Context'], ['memo', 'const ${1:Name} = memo(function ${1:Name}(${2:props}) {\n\treturn ${3:null};\n});', 'Memo component'], ['forwardRef', 'const ${1:Name} = forwardRef((props, ref) => {\n\treturn ${2:null};\n});', 'Forwarded ref'], ['rfc', 'export default function ${1:Component}(${2:props}) {\n\treturn (\n\t\t<div>${0}</div>\n\t);\n}', 'Function component'], ['Fragment', '<>\n\t${0}\n</>', 'Fragment']] },
    { id: 'preact', icon: 'preact.svg', mono: true, file: { javascript: ['javascript', 'jsx'], typescript: ['typescript', 'tsx'] }, name: 'Preact', cat: 'JavaScript', langs: JSTS, color: '#B07CFF', blurb: 'Tiny React alternative with signals.',
      c: [['h', 'h(${1:"div"}, ${2:null}, ${3})', 'Create element'], ['render', 'render(${1:<App />}, ${2:document.getElementById("app")});', 'Render to DOM'], ['signal', 'const ${1:count} = signal(${2:0});', 'Reactive value'], ['computed', 'const ${1:double} = computed(() => ${2});', 'Derived signal'], ['effect', 'effect(() => {\n\t${1}\n});', 'Signal effect'], ['useState', 'const [${1:state}, set${2:State}] = useState(${3:initial});', 'preact/hooks'], ['useEffect', 'useEffect(() => {\n\t${1}\n}, [${2}]);', 'preact/hooks'], ['useSignal', 'const ${1:value} = useSignal(${2:0});', '@preact/signals']] },
    { id: 'nextjs', icon: 'nextdotjs.svg', mono: true, file: { javascript: ['javascript', 'jsx'], typescript: ['typescript', 'tsx'] }, name: 'Next.js', cat: 'JavaScript', langs: JSTS, color: '#E6E6E6', blurb: 'App Router, route handlers, metadata and navigation.',
      c: [["'use client'", "'use client';", 'Client component directive'], ["'use server'", "'use server';", 'Server action directive'], ['useRouter', "const ${1:router} = useRouter();", 'next/navigation'], ['usePathname', 'const ${1:pathname} = usePathname();', 'next/navigation'], ['useSearchParams', 'const ${1:params} = useSearchParams();', 'next/navigation'], ['redirect', "redirect('${1:/}');", 'next/navigation'], ['notFound', 'notFound();', 'next/navigation'], ['NextResponse', 'NextResponse.json(${1:{}}, { status: ${2:200} })', 'Route handler response'], ['GET', 'export async function GET(request: Request) {\n\treturn NextResponse.json({ ${1} });\n}', 'Route handler'], ['POST', 'export async function POST(request: Request) {\n\tconst body = await request.json();\n\treturn NextResponse.json({ ${1} });\n}', 'Route handler'], ['generateMetadata', 'export const metadata = {\n\ttitle: \'${1}\',\n\tdescription: \'${2}\',\n};', 'Page metadata'], ['getServerSideProps', 'export async function getServerSideProps(context) {\n\treturn { props: { ${1} } };\n}', 'Pages router'], ['getStaticProps', 'export async function getStaticProps() {\n\treturn { props: { ${1} }, revalidate: ${2:60} };\n}', 'Pages router'], ['revalidatePath', "revalidatePath('${1:/}');", 'next/cache'], ['cookies', 'const ${1:store} = await cookies();', 'next/headers'], ['Link', '<Link href="${1:/}">${2}</Link>', 'next/link'], ['Image', '<Image src="${1}" alt="${2}" width={${3:500}} height={${4:300}} />', 'next/image']] },
    { id: 'remix', icon: 'remix.svg', mono: true, file: { javascript: ['javascript', 'jsx'], typescript: ['typescript', 'tsx'] }, name: 'Remix', cat: 'JavaScript', langs: JSTS, color: '#E0E0E0', blurb: 'Loaders, actions and nested routes.',
      c: [['loader', 'export async function loader({ request, params }) {\n\treturn json({ ${1} });\n}', 'Route loader'], ['action', 'export async function action({ request }) {\n\tconst form = await request.formData();\n\treturn redirect(${1:"/"});\n}', 'Route action'], ['useLoaderData', 'const ${1:data} = useLoaderData<typeof loader>();', 'Loader data'], ['useActionData', 'const ${1:data} = useActionData<typeof action>();', 'Action data'], ['useNavigation', 'const ${1:navigation} = useNavigation();', 'Pending UI'], ['meta', 'export const meta = () => [{ title: "${1}" }];', 'Route meta'], ['links', 'export const links = () => [${1}];', 'Route links'], ['Form', '<Form method="${1:post}">\n\t${0}\n</Form>', 'Remix form'], ['Outlet', '<Outlet />', 'Nested route'], ['json', 'json(${1:{}})', 'JSON response'], ['redirect', 'redirect(${1:"/"})', 'Redirect response']] },
    { id: 'vue', icon: 'vuedotjs.svg', mono: true, file: { _: ['html', 'vue'] }, name: 'Vue', cat: 'JavaScript', langs: ['javascript', 'typescript', 'html'], color: '#42B883', blurb: 'Composition API, directives and script setup.',
      c: [['ref', 'const ${1:value} = ref(${2:null});', 'Reactive ref'], ['reactive', 'const ${1:state} = reactive({ ${2} });', 'Reactive object'], ['computed', 'const ${1:total} = computed(() => ${2});', 'Computed'], ['watch', 'watch(${1:source}, (${2:value}, ${3:old}) => {\n\t${4}\n});', 'Watcher'], ['watchEffect', 'watchEffect(() => {\n\t${1}\n});', 'Auto-tracking watcher'], ['onMounted', 'onMounted(() => {\n\t${1}\n});', 'Lifecycle'], ['onUnmounted', 'onUnmounted(() => {\n\t${1}\n});', 'Lifecycle'], ['defineProps', 'const props = defineProps<{ ${1} }>();', 'Props'], ['defineEmits', 'const emit = defineEmits<{ (e: \'${1:change}\', value: ${2:string}): void }>();', 'Emits'], ['defineComponent', 'export default defineComponent({\n\tname: \'${1}\',\n\tsetup() {\n\t\t${0}\n\t},\n});', 'Component'], ['vue', '<script setup lang="ts">\n${1}\n</script>\n\n<template>\n\t${0}\n</template>\n\n<style scoped>\n</style>', 'Single-file component'], ['v-if', 'v-if="${1}"', 'Directive'], ['v-for', 'v-for="${1:item} in ${2:items}" :key="${1:item}.id"', 'Directive'], ['v-model', 'v-model="${1}"', 'Directive'], ['v-bind', ':${1:prop}="${2}"', 'Directive'], ['@click', '@click="${1}"', 'Event handler'], ['v-slot', '<template #${1:default}>${0}</template>', 'Slot']] },
    { id: 'nuxt', icon: 'nuxt.svg', mono: true, file: { _: ['html', 'vue'] }, name: 'Nuxt', cat: 'JavaScript', langs: ['javascript', 'typescript', 'html'], color: '#00DC82', blurb: 'Auto-imported composables and config.',
      c: [['useFetch', 'const { data, pending, error } = await useFetch(${1:"/api/"});', 'Data fetching'], ['useAsyncData', "const { data } = await useAsyncData('${1:key}', () => ${2});", 'Async data'], ['useState', "const ${1:state} = useState('${2:key}', () => ${3:null});", 'Shared state'], ['useRoute', 'const ${1:route} = useRoute();', 'Route'], ['useRouter', 'const ${1:router} = useRouter();', 'Router'], ['useHead', 'useHead({ title: \'${1}\' });', 'Head tags'], ['useRuntimeConfig', 'const ${1:config} = useRuntimeConfig();', 'Config'], ['definePageMeta', "definePageMeta({ layout: '${1:default}' });", 'Page meta'], ['defineNuxtConfig', 'export default defineNuxtConfig({\n\t${0}\n});', 'nuxt.config'], ['defineEventHandler', 'export default defineEventHandler(async (event) => {\n\treturn { ${0} };\n});', 'Server route'], ['navigateTo', "await navigateTo('${1:/}');", 'Navigation'], ['NuxtLink', '<NuxtLink to="${1:/}">${2}</NuxtLink>', 'Link']] },
    { id: 'svelte', icon: 'svelte.svg', mono: true, file: { _: ['html', 'svelte'] }, name: 'Svelte', cat: 'JavaScript', langs: ['javascript', 'typescript', 'html'], color: '#FF3E00', blurb: 'Runes, stores and template blocks.',
      c: [['$state', 'let ${1:value} = $state(${2:0});', 'Rune'], ['$derived', 'let ${1:double} = $derived(${2});', 'Rune'], ['$effect', '$effect(() => {\n\t${1}\n});', 'Rune'], ['$props', 'let { ${1} } = $props();', 'Rune'], ['onMount', 'onMount(() => {\n\t${1}\n});', 'Lifecycle'], ['writable', 'const ${1:store} = writable(${2});', 'Store'], ['{#if}', '{#if ${1:condition}}\n\t${0}\n{/if}', 'Block'], ['{#each}', '{#each ${1:items} as ${2:item}}\n\t${0}\n{/each}', 'Block'], ['{#await}', '{#await ${1:promise}}\n\t...\n{:then ${2:value}}\n\t${0}\n{:catch ${3:error}}\n{/await}', 'Block'], ['on:click', 'on:click={${1}}', 'Event'], ['bind:value', 'bind:value={${1}}', 'Binding'], ['svelte', '<script lang="ts">\n\t${1}\n</script>\n\n${0}\n\n<style>\n</style>', 'Component']] },
    { id: 'astro', icon: 'astro.svg', mono: true, file: { _: ['html', 'astro'] }, name: 'Astro', cat: 'JavaScript', langs: ['javascript', 'typescript', 'html'], color: '#FF5D01', blurb: 'Frontmatter, islands and content collections.',
      c: [['---', '---\n${0}\n---', 'Frontmatter fence'], ['Astro.props', 'const { ${1} } = Astro.props;', 'Props'], ['Astro.params', 'const { ${1} } = Astro.params;', 'Route params'], ['Astro.url', 'Astro.url.pathname', 'Current URL'], ['getCollection', "const ${1:posts} = await getCollection('${2:blog}');", 'astro:content'], ['getStaticPaths', 'export async function getStaticPaths() {\n\treturn [{ params: { ${1} } }];\n}', 'Dynamic routes'], ['client:load', 'client:load', 'Hydrate on load'], ['client:idle', 'client:idle', 'Hydrate when idle'], ['client:visible', 'client:visible', 'Hydrate when visible'], ['<slot />', '<slot />', 'Slot'], ['set:html', 'set:html={${1}}', 'Raw HTML']] },
    { id: 'express', icon: 'express.svg', mono: true, name: 'Express', cat: 'JavaScript', langs: JSTS, color: '#9AA4AF', blurb: 'Routes, middleware and responses.',
      c: [['app.get', "app.get('${1:/}', (req, res) => {\n\tres.send(${2});\n});", 'Route'], ['app.post', "app.post('${1:/}', (req, res) => {\n\tres.json(${2:req.body});\n});", 'Route'], ['app.use', 'app.use(${1});', 'Middleware'], ['express', "const express = require('express');\nconst app = express();\napp.use(express.json());\n\napp.listen(${1:3000}, () => console.log('listening'));", 'App skeleton'], ['res.status', 'res.status(${1:404}).json({ error: \'${2}\' });', 'Error response'], ['Router', 'const router = express.Router();', 'Router']] },
    { id: 'kivy', icon: 'kivy.png', mono: false, name: 'Kivy', cat: 'Python', langs: ['python'], color: '#FFB454', blurb: 'Widgets, layouts, properties and kv language.',
      c: [['kivy app', 'from kivy.app import App\nfrom kivy.uix.boxlayout import BoxLayout\n\nclass ${1:Main}(BoxLayout):\n\tpass\n\nclass ${2:My}App(App):\n\tdef build(self):\n\t\treturn ${1:Main}()\n\nif __name__ == "__main__":\n\t${2:My}App().run()', 'App skeleton'], ['App', 'App', 'kivy.app'], ['Builder.load_string', 'Builder.load_string("""\n${1}\n""")', 'kv language'], ['BoxLayout', 'BoxLayout(orientation="${1:vertical}")', 'kivy.uix'], ['GridLayout', 'GridLayout(cols=${1:2})', 'kivy.uix'], ['FloatLayout', 'FloatLayout()', 'kivy.uix'], ['Button', 'Button(text="${1}", on_press=${2:self.on_press})', 'kivy.uix'], ['Label', 'Label(text="${1}")', 'kivy.uix'], ['TextInput', 'TextInput(hint_text="${1}", multiline=False)', 'kivy.uix'], ['ScreenManager', 'sm = ScreenManager()\nsm.add_widget(Screen(name="${1:home}"))', 'kivy.uix'], ['StringProperty', '${1:name} = StringProperty("${2}")', 'kivy.properties'], ['NumericProperty', '${1:value} = NumericProperty(${2:0})', 'kivy.properties'], ['ObjectProperty', '${1:ref} = ObjectProperty(None)', 'kivy.properties'], ['BooleanProperty', '${1:flag} = BooleanProperty(False)', 'kivy.properties'], ['Clock.schedule_once', 'Clock.schedule_once(${1:callback}, ${2:0})', 'kivy.clock'], ['Clock.schedule_interval', 'Clock.schedule_interval(${1:callback}, ${2:1 / 60})', 'kivy.clock'], ['on_start', 'def on_start(self):\n\t${0:pass}', 'App event'], ['Window.size', 'Window.size = (${1:400}, ${2:700})', 'kivy.core.window']] },
    { id: 'kivymd', icon: 'kivymd.png', mono: false, name: 'KivyMD', cat: 'Python', langs: ['python'], color: '#7E57C2', blurb: 'Material Design widgets for Kivy.',
      c: [['kivymd app', 'from kivymd.app import MDApp\nfrom kivymd.uix.screen import MDScreen\nfrom kivymd.uix.label import MDLabel\n\nclass ${1:My}App(MDApp):\n\tdef build(self):\n\t\tself.theme_cls.primary_palette = "${2:Blue}"\n\t\tself.theme_cls.theme_style = "${3:Dark}"\n\t\treturn MDScreen(MDLabel(text="${4:Hello}", halign="center"))\n\nif __name__ == "__main__":\n\t${1:My}App().run()', 'App skeleton'], ['MDApp', 'MDApp', 'kivymd.app'], ['MDScreen', 'MDScreen(${1})', 'kivymd.uix.screen'], ['MDLabel', 'MDLabel(text="${1}", halign="${2:center}")', 'kivymd.uix.label'], ['MDButton', 'MDButton(MDButtonText(text="${1}"), style="${2:elevated}")', 'kivymd.uix.button'], ['MDTextField', 'MDTextField(MDTextFieldHintText(text="${1}"), mode="${2:outlined}")', 'kivymd.uix.textfield'], ['MDCard', 'MDCard(style="${1:elevated}")', 'kivymd.uix.card'], ['MDBoxLayout', 'MDBoxLayout(orientation="${1:vertical}", padding="${2:16dp}", spacing="${3:12dp}")', 'kivymd.uix.boxlayout'], ['MDTopAppBar', 'MDTopAppBar(MDTopAppBarTitle(text="${1}"))', 'kivymd.uix.appbar'], ['MDDialog', 'MDDialog(MDDialogHeadlineText(text="${1}"))', 'kivymd.uix.dialog'], ['MDSnackbar', 'MDSnackbar(MDSnackbarText(text="${1}")).open()', 'kivymd.uix.snackbar'], ['theme_cls', 'self.theme_cls.${1:primary_palette} = "${2}"', 'Theme'], ['dp', 'dp(${1:16})', 'kivy.metrics']] },
    { id: 'flet', icon: 'flet.png', mono: false, name: 'Flet', cat: 'Python', langs: ['python'], color: '#00B8D4', blurb: 'Flutter-powered Python apps.',
      c: [['flet app', 'import flet as ft\n\ndef main(page: ft.Page):\n\tpage.title = "${1:App}"\n\tpage.add(ft.Text("${2:Hello}"))\n\nft.app(target=main)', 'App skeleton'], ['ft.Page', 'ft.Page', 'Page'], ['page.add', 'page.add(${1})', 'Add controls'], ['page.update', 'page.update()', 'Refresh the UI'], ['ft.Text', 'ft.Text("${1}", size=${2:16})', 'Control'], ['ft.TextField', 'ft.TextField(label="${1}", on_change=${2})', 'Control'], ['ft.ElevatedButton', 'ft.ElevatedButton("${1}", on_click=${2})', 'Control'], ['ft.IconButton', 'ft.IconButton(icon=ft.Icons.${1:ADD}, on_click=${2})', 'Control'], ['ft.Column', 'ft.Column([${1}], spacing=${2:10})', 'Layout'], ['ft.Row', 'ft.Row([${1}], alignment=ft.MainAxisAlignment.${2:CENTER})', 'Layout'], ['ft.Container', 'ft.Container(content=${1}, padding=${2:10})', 'Layout'], ['ft.AppBar', 'ft.AppBar(title=ft.Text("${1}"))', 'Control'], ['ft.Checkbox', 'ft.Checkbox(label="${1}", value=False)', 'Control'], ['ft.Dropdown', 'ft.Dropdown(options=[ft.dropdown.Option("${1}")])', 'Control'], ['ft.SnackBar', 'page.open(ft.SnackBar(ft.Text("${1}")))', 'Control']] },
    { id: 'flask', icon: 'flask.svg', mono: true, name: 'Flask', cat: 'Python', langs: ['python'], color: '#CFCFCF', blurb: 'Routes, templates and requests.',
      c: [['flask app', 'from flask import Flask, render_template, request, jsonify\n\napp = Flask(__name__)\n\n@app.route("/")\ndef index():\n\treturn ${1:"Hello"}\n\nif __name__ == "__main__":\n\tapp.run(debug=True)', 'App skeleton'], ['@app.route', '@app.route("${1:/}", methods=["${2:GET}"])\ndef ${3:view}():\n\t${0:pass}', 'Route'], ['render_template', 'render_template("${1:index.html}", ${2})', 'Template'], ['jsonify', 'jsonify(${1})', 'JSON response'], ['request.form', 'request.form["${1}"]', 'Form data'], ['request.json', 'request.get_json()', 'JSON body'], ['redirect', 'redirect(url_for("${1}"))', 'Redirect'], ['abort', 'abort(${1:404})', 'Error']] },
    { id: 'fastapi', icon: 'fastapi.svg', mono: true, name: 'FastAPI', cat: 'Python', langs: ['python'], color: '#05998B', blurb: 'Typed endpoints and Pydantic models.',
      c: [['fastapi app', 'from fastapi import FastAPI\n\napp = FastAPI()\n\n@app.get("/")\nasync def root():\n\treturn {"message": "${1:Hello}"}', 'App skeleton'], ['@app.get', '@app.get("${1:/}")\nasync def ${2:handler}(${3}):\n\t${0:return {}}', 'Endpoint'], ['@app.post', '@app.post("${1:/}")\nasync def ${2:handler}(${3:body}: ${4:Model}):\n\t${0:return body}', 'Endpoint'], ['BaseModel', 'class ${1:Item}(BaseModel):\n\t${2:name}: ${3:str}', 'Pydantic model'], ['Depends', 'Depends(${1})', 'Dependency'], ['HTTPException', 'raise HTTPException(status_code=${1:404}, detail="${2}")', 'Error']] },
    { id: 'django', icon: 'django.svg', mono: true, name: 'Django', cat: 'Python', langs: ['python'], color: '#44B78B', blurb: 'Models, views and URL patterns.',
      c: [['model', 'class ${1:Name}(models.Model):\n\t${2:title} = models.CharField(max_length=${3:200})\n\n\tdef __str__(self):\n\t\treturn self.${2:title}', 'Model'], ['CharField', 'models.CharField(max_length=${1:200})', 'Field'], ['TextField', 'models.TextField(blank=True)', 'Field'], ['ForeignKey', 'models.ForeignKey(${1:Model}, on_delete=models.CASCADE)', 'Field'], ['DateTimeField', 'models.DateTimeField(auto_now_add=True)', 'Field'], ['path', 'path("${1}", views.${2:view}, name="${3}")', 'URL pattern'], ['render', 'render(request, "${1:template.html}", ${2:{}})', 'Shortcut'], ['get_object_or_404', 'get_object_or_404(${1:Model}, pk=${2:pk})', 'Shortcut'], ['HttpResponse', 'HttpResponse(${1})', 'Response'], ['JsonResponse', 'JsonResponse(${1:{}})', 'Response']] },
    { id: 'laravel', icon: 'laravel.svg', mono: true, name: 'Laravel', cat: 'PHP', langs: ['php'], color: '#FF5C4D', blurb: 'Routes, Eloquent, Blade helpers and facades.',
      c: [['Route::get', "Route::get('${1:/}', [${2:Controller}::class, '${3:index}']);", 'Route'], ['Route::post', "Route::post('${1:/}', [${2:Controller}::class, '${3:store}']);", 'Route'], ['Route::resource', "Route::resource('${1:posts}', ${2:PostController}::class);", 'Resource routes'], ['Route::middleware', "Route::middleware('${1:auth}')->group(function () {\n\t${0}\n});", 'Route group'], ['controller', 'class ${1:Name}Controller extends Controller\n{\n\tpublic function ${2:index}(Request $request)\n\t{\n\t\t${0}\n\t}\n}', 'Controller'], ['model', 'class ${1:Name} extends Model\n{\n\tprotected $fillable = [${2}];\n}', 'Eloquent model'], ['Schema::create', "Schema::create('${1:table}', function (Blueprint \\$table) {\n\t\\$table->id();\n\t${0}\n\t\\$table->timestamps();\n});", 'Migration'], ['$table->string', "\\$table->string('${1:name}');", 'Column'], ['$table->foreignId', "\\$table->foreignId('${1:user_id}')->constrained()->cascadeOnDelete();", 'Column'], ['::where', "::where('${1:column}', ${2:\\$value})->get()", 'Eloquent'], ['::with', "::with('${1:relation}')->get()", 'Eloquent'], ['hasMany', 'return \\$this->hasMany(${1:Model}::class);', 'Relation'], ['belongsTo', 'return \\$this->belongsTo(${1:Model}::class);', 'Relation'], ['validate', "\\$request->validate([\n\t'${1:field}' => '${2:required}',\n]);", 'Validation'], ['view', "return view('${1:name}', compact(${2}));", 'View'], ['response()->json', 'return response()->json(${1:[]}, ${2:200});', 'JSON'], ['redirect()->route', "return redirect()->route('${1:name}');", 'Redirect'], ['Auth::user', 'Auth::user()', 'Facade'], ['Cache::remember', "Cache::remember('${1:key}', ${2:3600}, fn () => ${3});", 'Cache'], ['Log::info', "Log::info('${1}');", 'Log'], ['@foreach', '@foreach (${1:\\$items} as ${2:\\$item})\n\t${0}\n@endforeach', 'Blade'], ['@if', '@if (${1})\n\t${0}\n@endif', 'Blade'], ['@extends', "@extends('${1:layouts.app}')", 'Blade']] },
  ];

  PACKS.push(...(EX.EXTRA_PACKS || []));
  // The file extension each framework's files use: [language, extension]. Frameworks without an entry keep the
  // extension of their language (Flask -> .py, Rails -> .rb ...), which the editor shows on the language button.
  const FILE_EXT = {
    solid: { javascript: ['javascript', 'jsx'], typescript: ['typescript', 'tsx'] },
    angular: { typescript: ['typescript', 'ts'], html: ['html', 'html'] },
    nestjs: { typescript: ['typescript', 'ts'] },
    phoenix: { elixir: ['elixir', 'ex'] },
    terraform: { hcl: ['hcl', 'tf'] },
    kubernetes: { yaml: ['yaml', 'yaml'] },
    actions: { yaml: ['yaml', 'yml'] },
    ansible: { yaml: ['yaml', 'yml'] },
    helm: { yaml: ['yaml', 'yaml'] },
    nginx: { ini: ['ini', 'conf'] },
    cmake: { ini: ['ini', 'cmake'] },
    maven: { kotlin: ['kotlin', 'kts'], java: ['java', 'java'], xml: ['xml', 'xml'] },
    compose: { kotlin: ['kotlin', 'kt'] },
    redisdb: { redis: ['redis', 'redis'], shell: ['shell', 'sh'] },
    postgres: { sql: ['sql', 'sql'], pgsql: ['pgsql', 'sql'] },
    mysql: { sql: ['sql', 'sql'], mysql: ['mysql', 'sql'] },
    unity: { csharp: ['csharp', 'cs'] },
    dotnet: { csharp: ['csharp', 'cs'] },
    qt: { cpp: ['cpp', 'cpp'] },
    flutter: { dart: ['dart', 'dart'] },
  };
  PACKS.forEach((p) => { if (!p.file && FILE_EXT[p.id]) p.file = FILE_EXT[p.id]; });
  const EXTS = [
    { id: 'autotags', name: 'Auto-close Tags', cat: 'Extensions', blurb: 'Closes HTML and JSX tags as you type.', def: true },
    { id: 'rainbow', name: 'Rainbow Brackets', cat: 'Extensions', blurb: 'Colours matching brackets by depth and draws guides.', def: true },
    { id: 'errorlens', name: 'Error Lens', cat: 'Extensions', blurb: 'Shows the problem message at the end of the line.', def: true },
    { id: 'params', name: 'Parameter Colours', cat: 'Extensions', blurb: 'Highlights function parameters inside their bodies.', def: true },
    { id: 'minimap', name: 'Minimap', cat: 'Extensions', blurb: 'A zoomed-out overview of the file on the right.', def: true },
    { id: 'wrap', name: 'Word Wrap', cat: 'Extensions', blurb: 'Wraps long lines instead of scrolling sideways.', def: false },
    { id: 'caret', name: 'Smooth Caret', cat: 'Extensions', blurb: 'Animates the cursor between positions.', def: true },
    { id: 'sticky', name: 'Whitespace Marks', cat: 'Extensions', blurb: 'Shows spaces and tabs inside the code.', def: false },
  ];

  /* ------------------------------------------------------------------ toolchains (what a language needs to run and to report real errors) */
  const TOOL_NAMES = { javascript: 'JavaScript (Node.js)', typescript: 'TypeScript (Node.js)', python: 'Python', java: 'Java (JDK)', cpp: 'C / C++ compiler', rust: 'Rust (rustc, cargo)', go: 'Go', ruby: 'Ruby', php: 'PHP', perl: 'Perl', lua: 'Lua', r: 'R', julia: 'Julia', elixir: 'Elixir', dart: 'Dart SDK', swift: 'Swift', shell: 'Shell (bash)', powershell: 'PowerShell', coffeescript: 'CoffeeScript', clojure: 'Clojure', scala: 'Scala', csharp: 'C# (.NET SDK)', kotlin: 'Kotlin', fsharp: 'F# (.NET SDK)', pascal: 'Free Pascal', 'objective-c': 'Objective-C (clang)' };
  const TOOL_LOOK = { javascript: ['javascript.svg', '#F7DF1E'], typescript: ['typescript.svg', '#3C8CE8'], python: ['python.svg', '#5B9BD5'], java: ['openjdk.svg', '#F89820'], cpp: ['cplusplus.svg', '#659AD2'], rust: ['rust.svg', '#DEA584'], go: ['go.svg', '#00ADD8'], ruby: ['ruby.svg', '#E5484D'], php: ['php.svg', '#8892BF'], perl: ['perl.svg', '#7A86D8'], lua: ['lua.svg', '#6C74D8'], r: ['r.svg', '#3E86D8'], julia: ['julia.svg', '#A56BC0'], elixir: ['elixir.svg', '#A279D4'], dart: ['dart.svg', '#40C4FF'], swift: ['swift.svg', '#F05138'], shell: ['gnubash.svg', '#4EAA25'], powershell: ['powershell.svg', '#5391FE'], coffeescript: ['coffeescript.svg', '#C8A078'], clojure: ['clojure.svg', '#5881D8'], scala: ['scala.svg', '#E8504D'], csharp: ['csharp.svg', '#B57CD8'], kotlin: ['kotlin.svg', '#A97BFF'], fsharp: ['fsharp.svg', '#4BA3D6'], pascal: ['delphi.svg', '#EE3E52'], 'objective-c': ['apple.svg', '#B5B5B5'] };
  const TOOLS = Object.keys(TOOL_NAMES).map((id) => ({ id: 'tool-' + id, lang: id, name: TOOL_NAMES[id], cat: 'Toolchains', langs: [id], icon: TOOL_LOOK[id][0], mono: true, color: TOOL_LOOK[id][1] }));
  const toolStatus = new Map();
  let toolsLoading = false;
  async function refreshTools() {
    if (toolsLoading || !window.__TAURI__) return;
    toolsLoading = true; render();
    try {
      const rows = await EX.invoke('tools_status', { langs: TOOLS.map((t) => t.lang) }, { quiet: true });
      rows.forEach((r) => toolStatus.set(r.lang, r));
    } catch (_) { /* leave unknown */ }
    toolsLoading = false; render();
  }
  async function setupTool(t) {
    const r = toolStatus.get(t.lang);
    if (!r) return refreshTools();
    const m = r.missing[0];
    if (!m) return EX.toast(t.name + ' is ready');
    const cmd = m.install.join('\n');
    const choice = await EX.modal({
      title: 'Set up ' + t.name,
      text: 'Excalibur needs ' + m.name + ': ' + m.why + '. ' + (cmd ? 'Run this in the terminal:  ' + cmd : 'Download it from ' + m.url + '.') + ' Then press Re-check.',
      buttons: [{ label: 'Close', value: 'x' }, ...(m.url ? [{ label: 'Website', value: 'web' }] : []), ...(cmd ? [{ label: 'Copy command', kind: 'primary', value: 'copy' }] : [])],
    });
    if (choice === 'copy') { try { await navigator.clipboard.writeText(cmd); EX.toast('Command copied'); } catch (_) {} }
    if (choice === 'web') EX.invoke('open_url', { url: 'https://' + m.url }, { quiet: true }).catch(() => {});
  }
  EX.store && (EX.store.tools = TOOLS);

  /* ------------------------------------------------------------------ state */
  const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (_) { return {}; } };
  let state = load(); // id -> true | false (explicit); packs default to false, extensions to their default
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {} };
  const isOn = (id) => {
    if (id in state) return !!state[id];
    const e = EXTS.find((x) => x.id === id);
    return e ? !!e.def : false;
  };
  const busy = new Set();
  const note = new Map(); // pack id -> status text
  EX.store = { isOn, setExt: (id, on) => setExt(id, on), packs: PACKS, extensions: EXTS, tools: TOOLS, iconUrl: (p) => 'assets/icons/frameworks/' + p.icon };

  /* ------------------------------------------------------------------ effects */
  function applyExtensions() {
    const ed = EX.editor;
    if (!ed) return;
    ed.updateOptions({
      bracketPairColorization: { enabled: isOn('rainbow') },
      guides: { bracketPairs: isOn('rainbow'), indentation: true },
      minimap: { enabled: isOn('minimap'), renderCharacters: false, scale: 1 },
      wordWrap: isOn('wrap') ? 'on' : 'off',
      cursorSmoothCaretAnimation: isOn('caret') && EX.settings.get('motion') !== 'reduced' ? 'on' : 'off',
      renderWhitespace: isOn('sticky') ? 'all' : 'none',
    });
    document.body.classList.toggle('no-errorlens', !isOn('errorlens'));
    document.body.classList.toggle('no-params', !isOn('params'));
  }

  const typeLibs = new Map(); // pack id -> disposables
  async function fetchText(url) {
    const k = 'ex.store.cache.' + url;
    try { const c = localStorage.getItem(k); if (c) return c; } catch (_) {}
    const r = await fetch(url);
    if (!r.ok) throw new Error(String(r.status));
    const t = await r.text();
    try { localStorage.setItem(k, t); } catch (_) {}
    return t;
  }
  async function addTypes(pack) {
    if (!pack.types || typeLibs.has(pack.id)) return;
    const ts = window.monaco.languages.typescript;
    const ds = [];
    for (const [spec, file, path] of pack.types) {
      const text = await fetchText(`https://cdn.jsdelivr.net/npm/${spec}/${file}`);
      const uri = 'file:///' + path;
      ds.push(ts.javascriptDefaults.addExtraLib(text, uri), ts.typescriptDefaults.addExtraLib(text, uri));
    }
    typeLibs.set(pack.id, ds);
  }
  function removeTypes(pack) { (typeLibs.get(pack.id) || []).forEach((d) => d.dispose()); typeLibs.delete(pack.id); }

  async function install(pack) {
    busy.add(pack.id); note.delete(pack.id); render();
    state[pack.id] = true; save();
    try {
      if (pack.id === 'tailwind' && EX.tailwind) { note.set(pack.id, await EX.tailwind.install()); }
      else { await addTypes(pack); if (pack.types) note.set(pack.id, 'Type definitions loaded'); }
    }
    catch (_) { note.set(pack.id, 'Installed. Type definitions need a connection, completions work offline'); }
    busy.delete(pack.id); render();
    EX.toast && EX.toast(`${pack.name} IntelliSense installed`);
  }
  function uninstall(pack) {
    state[pack.id] = false; save(); removeTypes(pack); if (pack.id === 'tailwind' && EX.tailwind) EX.tailwind.remove(); note.delete(pack.id); render();
    EX.toast && EX.toast(`${pack.name} removed`);
  }
  function setExt(id, on) { state[id] = !!on; save(); applyExtensions(); render(); }
  function toggleExt(e) { state[e.id] = !isOn(e.id); save(); applyExtensions(); render(); }


  /* ------------------------------------------------------------------ detail page (opens as a tab, like VS Code's extension page) */
  const INFO = {
    react: { about: 'React builds user interfaces from small components written in JSX. This pack adds hooks, component and context snippets, and loads the real React type definitions so props, hooks and events are fully typed in .jsx and .tsx files.', prereq: ['Node.js 18 or newer and a package manager (npm, pnpm or bun)', 'A bundler or framework that understands JSX, such as Vite or Next.js'], start: ['npm create vite@latest my-app -- --template react', 'cd my-app && npm install && npm run dev'] },
    preact: { about: 'Preact is a 3 kB alternative to React with the same API, plus signals for fine-grained updates.', prereq: ['Node.js 18+ and npm/pnpm/bun'], start: ['npm create vite@latest my-app -- --template preact'] },
    nextjs: { about: 'Next.js is the React framework for the web: file-based routing, server components, route handlers and metadata. The pack adds App Router snippets and helpers.', prereq: ['Node.js 18.18 or newer'], start: ['npx create-next-app@latest my-app'] },
    remix: { about: 'Remix is a full-stack React framework built on web standards: loaders, actions and nested routes.', prereq: ['Node.js 18+'], start: ['npx create-remix@latest'] },
    vue: { about: 'Vue is a progressive framework for building interfaces. Files use the .vue single-file-component format; this pack adds script-setup, ref/computed and directive snippets.', prereq: ['Node.js 18+ and npm/pnpm/bun'], start: ['npm create vue@latest'] },
    nuxt: { about: 'Nuxt is the Vue meta-framework: auto-imports, file-based routing, server routes and data fetching helpers.', prereq: ['Node.js 18+'], start: ['npx nuxi@latest init my-app'] },
    svelte: { about: 'Svelte compiles components to small, fast JavaScript. Files use the .svelte extension; the pack adds runes ($state, $derived) and template snippets.', prereq: ['Node.js 18+'], start: ['npx sv create my-app'] },
    astro: { about: 'Astro builds content-focused sites that ship little JavaScript, with .astro components and islands.', prereq: ['Node.js 18.17+'], start: ['npm create astro@latest'] },
    angular: { about: 'Angular is a full platform for building web apps with TypeScript: components, services, signals and the new control-flow syntax.', prereq: ['Node.js 18.19+ and the Angular CLI'], start: ['npm install -g @angular/cli', 'ng new my-app'] },
    express: { about: 'Express is the minimal web framework for Node.js: routes, middleware and JSON APIs.', prereq: ['Node.js 18+'], start: ['npm init -y && npm install express'] },
    nestjs: { about: 'NestJS is a structured server framework for Node.js using TypeScript decorators, modules and dependency injection.', prereq: ['Node.js 18+'], start: ['npm i -g @nestjs/cli', 'nest new my-api'] },
    flask: { about: 'Flask is a lightweight Python web framework. The pack adds route, blueprint, request and template snippets.', prereq: ['Python 3.9+ and pip'], start: ['python3 -m venv .venv && source .venv/bin/activate', 'pip install flask'] },
    django: { about: 'Django is the batteries-included Python web framework: ORM, admin, auth and templates.', prereq: ['Python 3.10+ and pip'], start: ['pip install django', 'django-admin startproject mysite'] },
    fastapi: { about: 'FastAPI builds fast, typed Python APIs with automatic OpenAPI docs.', prereq: ['Python 3.9+ and pip'], start: ['pip install "fastapi[standard]"', 'fastapi dev main.py'] },
    kivy: { about: 'Kivy is a Python framework for touch and desktop apps with its own UI toolkit and kv language.', prereq: ['Python 3.9+ and pip'], start: ['pip install kivy'] },
    laravel: { about: 'Laravel is the PHP framework for web artisans: routing, Eloquent ORM, Blade templates and queues.', prereq: ['PHP 8.2+', 'Composer'], start: ['composer create-project laravel/laravel my-app', 'php artisan serve'] },
    rails: { about: 'Ruby on Rails is the convention-over-configuration web framework: models, controllers, migrations and routes.', prereq: ['Ruby 3.1+', 'Bundler'], start: ['gem install rails', 'rails new my-app'] },
    gin: { about: 'Gin is a high-performance HTTP framework for Go with routing, middleware and JSON binding.', prereq: ['Go 1.21+'], start: ['go mod init example.com/app', 'go get -u github.com/gin-gonic/gin'] },
    tauri: { about: 'Tauri builds small desktop apps with a Rust backend and a web front end. Excalibur itself is built with it.', prereq: ['Rust (rustup)', 'Node.js or bun for the front end'], start: ['npm create tauri-app@latest'] },
    springboot: { about: 'Spring Boot makes it easy to build production-grade Java applications with minimal configuration.', prereq: ['JDK 17 or newer', 'Maven or Gradle'], start: ['Create a project at start.spring.io'] },
    dotnet: { about: 'ASP.NET Core builds web APIs and apps in C# with minimal APIs, dependency injection and LINQ.', prereq: ['.NET SDK 8 or newer'], start: ['dotnet new web -o MyApp', 'dotnet run --project MyApp'] },
    flutter: { about: 'Flutter builds natively compiled apps for mobile, web and desktop from one Dart code base.', prereq: ['Flutter SDK (includes Dart)'], start: ['flutter create my_app', 'flutter run'] },
    docker: { about: 'Docker packages applications into containers. The pack adds Dockerfile, multi-stage build, healthcheck and Compose snippets.', prereq: ['Docker Desktop or Docker Engine'], start: ['docker build -t app .', 'docker run --rm -p 8080:8080 app'] },
    kubernetes: { about: 'Kubernetes orchestrates containers at scale. The pack adds Deployment, Service, Ingress, ConfigMap and probe snippets.', prereq: ['kubectl and a cluster (minikube, kind or a cloud cluster)'], start: ['kubectl apply -f deployment.yaml'] },
    terraform: { about: 'Terraform describes infrastructure as code in HCL. Files use the .tf extension.', prereq: ['Terraform CLI'], start: ['terraform init', 'terraform plan'] },
    tailwind: { about: 'Tailwind CSS is a utility-first CSS framework. This pack runs Tailwind Labs\u2019 official language server (`@tailwindcss/language-server`, the engine behind their own VS Code extension). Installing downloads it with npm (Node.js is required; without it a reduced offline mode built from Tailwind\u2019s published default theme is used). It reads your project\u2019s tailwind.config, so custom colours and plugins appear too. Inside class="", className="", clsx()/cn() calls and @apply you get completions with colour swatches and the generated CSS, plus hover that shows what a class does (including variants like md:hover:). The server\u2019s own warnings appear as squiggles (two classes setting the same CSS, such as block and flex; unknown variants, config paths and @apply classes; variant order) with its quick fixes in the lightbulb (\u2318.). Once downloaded it works offline.', prereq: ['Node.js and a build step (Vite, Next.js or the Tailwind CLI)'], start: ['npm install -D tailwindcss'] },
    pytest: { about: 'pytest is the standard Python test runner: fixtures, parametrisation and clean assertions.', prereq: ['Python 3.8+ and pip'], start: ['pip install pytest', 'pytest'] },
    numpy: { about: 'NumPy provides fast n-dimensional arrays and numerical routines for Python.', prereq: ['Python 3.9+ and pip'], start: ['pip install numpy'] },
    pandas: { about: 'pandas offers DataFrames for data analysis and cleaning in Python.', prereq: ['Python 3.9+ and pip'], start: ['pip install pandas'] },
    pytorch: { about: 'PyTorch is a deep-learning framework with tensors, autograd and neural-network modules.', prereq: ['Python 3.9+ and pip'], start: ['pip install torch'] },
  };
  const LANG_TOOL = { javascript: 'javascript', typescript: 'typescript', python: 'python', php: 'php', ruby: 'ruby', go: 'go', rust: 'rust', java: 'java', kotlin: 'kotlin', csharp: 'csharp', swift: 'swift', dart: 'dart', elixir: 'elixir', cpp: 'cpp', shell: 'shell', lua: 'lua', r: 'r', scala: 'scala', julia: 'julia' };
  const ESC_H = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const cleanSnip = (t) => t.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{\d+\}|\$\d+/g, '').replace(/\\\$/g, '$').split('\n').slice(0, 8).join('\n').replace(/\t/g, '  ');
  const EXT_INFO = {
    autotags: ['Typing the opening tag in HTML, Vue, Svelte, JSX and TSX adds the matching closing tag automatically.', 'Type <div> and </div> appears with the cursor between them.'],
    rainbow: ['Colours matching bracket pairs by nesting depth (six colours) and draws guides, so you can see which bracket closes which.', ''],
    errorlens: ['Shows each problem\u2019s message at the end of its line, in addition to the underline, so you do not have to hover.', ''],
    params: ['Highlights a function\u2019s parameters wherever they are used inside its body, in every supported language.', ''],
    minimap: ['A zoomed-out overview of the whole file on the right edge for fast scrolling.', ''],
    wrap: ['Wraps long lines at the edge of the editor instead of scrolling sideways.', 'Off by default.'],
    caret: ['The cursor glides between positions instead of jumping.', ''],
    sticky: ['Draws dots for spaces and arrows for tabs, to help with indentation problems.', 'Off by default.'],
  };
  function detailPage(x) {
    const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
    return (host) => {
      const pg = mk('div', 'pg');
      const u = x.icon ? 'assets/icons/frameworks/' + x.icon : '';
      const logo = x.icon ? `<span class="pg-logo" style="--c:${x.color}"><i style="-webkit-mask-image:url('${u}');mask-image:url('${u}')"></i></span>` : `<span class="pg-logo" style="--c:${x.color}"><b>${ESC_H(x.name[0])}</b></span>`;
      const on = x.kind === 'tool' ? !!(toolStatus.get(x.lang) || {}).installed : isOn(x.id);
      const exts = x.kind === 'pack' && x.file ? Object.values(x.file).map((f) => '.' + f[1]).filter((v, i, a) => a.indexOf(v) === i) : [];
      const label = x.kind === 'ext' ? (on ? 'Turn off' : 'Turn on') : x.kind === 'tool' ? 'Re-check' : on ? 'Uninstall' : 'Install';
      const head = mk('div', 'pg-head', `${logo}<div><h1 class="pg-title">${ESC_H(x.name)}</h1><div class="pg-meta"><span>${ESC_H(x.kind === 'ext' ? 'Editor extension' : x.kind === 'tool' ? 'Toolchain' : x.cat + ' framework')}</span>${(x.langs || []).map((l) => `<i>${ESC_H(l)}</i>`).join('')}${exts.map((e) => `<i>${ESC_H(e)}</i>`).join('')}<span>${on ? (x.kind === 'tool' ? '\u2713 Ready' : '\u2713 Installed') : ''}</span></div><div class="pg-actions"></div></div>`);
      const btn = mk('button', 'pg-btn' + (on && x.kind !== 'tool' ? '' : ' primary'), label);
      btn.onclick = () => (x.kind === 'ext' ? toggleExt(EXTS.find((e) => e.id === x.id)) : x.kind === 'tool' ? refreshTools() : isOn(x.id) ? uninstall(PACKS.find((p) => p.id === x.id)) : install(PACKS.find((p) => p.id === x.id)));
      head.querySelector('.pg-actions').appendChild(btn);
      const docs = EX.DOCS && EX.DOCS[x.kind === 'tool' ? x.lang : x.id];
      if (docs) { const d = mk('button', 'pg-btn', 'Documentation \u2197'); d.onclick = () => EX.invoke('open_url', { url: docs.links[0][1] }, { quiet: true }).catch(() => {}); head.querySelector('.pg-actions').appendChild(d); }
      pg.appendChild(head);

      // ---- about
      let md = '## About\n\n';
      if (x.kind === 'ext') { const i = EXT_INFO[x.id] || [x.blurb, '']; md += i[0] + (i[1] ? '\n\n*' + i[1] + '*' : ''); }
      else if (x.kind === 'tool') md += `Excalibur runs ${x.name.split(' (')[0]} files by calling the language\u2019s official toolchain on your computer, and uses its parser or compiler to underline real errors as you type. Without it you still get Excalibur\u2019s built-in IntelliSense: completions, hover documentation, outline, rename and go to definition.`;
      else {
        const info = INFO[x.id];
        md += (info ? info.about : x.blurb) + '\n\nInstalling adds **' + x.c.length + ' snippets and completions** for ' + x.langs.join(', ') + (x.types ? ', plus real type definitions' : '') + ', and hover documentation for every name it adds. Everything except the type definitions works offline.';
        if (exts.length) md += '\n\nFiles for this framework use the extension ' + exts.map((e) => '`' + e + '`').join(', ') + '; Excalibur switches it for you when you pick the framework in the language list.';
      }
      pg.appendChild(mk('div', 'as-lbody pg-body', ''));
      pg.lastChild.innerHTML = EX.md(md);

      // ---- prerequisites
      const pre = mk('div', '', '<h2>Prerequisites</h2><div class="pg-pre"></div>');
      const box = pre.querySelector('.pg-pre');
      const req = (ok, title, sub) => box.appendChild(mk('div', 'pg-req ' + (ok === null ? '' : ok ? 'ok' : 'bad'), `<span class="dot"></span><div><b>${ESC_H(title)}</b><small>${ESC_H(sub || '')}</small></div>`));
      if (x.kind === 'ext') req(true, 'None', 'Built into Excalibur. Nothing else to install.');
      else if (x.kind === 'tool') {
        const st = toolStatus.get(x.lang);
        if (!st) req(null, 'Checking\u2026', 'Press Re-check to look for it on your computer.');
        else if (st.installed) req(true, (st.found[0] || {}).name + ' found', (st.found[0] || {}).path || '');
        else (st.missing || []).forEach((m) => req(false, m.name + ' is not installed', m.why + (m.install.length ? '. Install with: ' + m.install.join(' ; ') : '') + (m.url ? '  (' + m.url + ')' : '')));
      } else {
        const info = INFO[x.id];
        (info ? info.prereq : ['The ' + x.langs[0] + ' language toolchain']).forEach((p) => req(null, p, ''));
        [...new Set(x.langs.map((l) => LANG_TOOL[l]).filter(Boolean))].forEach((lt) => {
          const st = toolStatus.get(lt);
          req(st ? !!st.installed : null, (TOOL_NAMES[lt] || lt) + (st ? (st.installed ? ' \u2014 ready on this computer' : ' \u2014 not found on this computer') : ''), st && !st.installed && st.missing[0] ? 'Install: ' + (st.missing[0].install[0] || st.missing[0].url) : st ? ((st.found[0] || {}).version || '') : 'Open the Toolchains tab to check');
        });
        if (!toolStatus.size) refreshTools();
      }
      pg.appendChild(pre);

      // ---- getting started
      const info = INFO[x.id];
      if (info && info.start) { const g = mk('div', 'as-lbody pg-body', ''); g.innerHTML = EX.md('## Getting started\n\n```bash\n' + info.start.join('\n') + '\n```'); pg.appendChild(g); }
      if (x.kind === 'tool') { const st = toolStatus.get(x.lang); const m = st && st.missing[0]; if (m && m.install.length) { const g = mk('div', 'as-lbody pg-body', ''); g.innerHTML = EX.md('## Install\n\n```bash\n' + m.install.join('\n') + '\n```'); pg.appendChild(g); } }

      // ---- what it adds
      if (x.kind === 'pack') {
        const rows = x.c.slice(0, 40).map(([l, t, d]) => `<tr><td>${ESC_H(l)}</td><td>${ESC_H(d || '')}</td></tr>`).join('');
        pg.appendChild(mk('div', '', `<h2>What it adds</h2><table>${rows}</table>${x.c.length > 40 ? `<p>\u2026and ${x.c.length - 40} more.</p>` : ''}`));
        const ex = x.c[0];
        if (ex) { const g = mk('div', 'as-lbody pg-body', ''); g.innerHTML = EX.md('## Example\n\nType `' + ex[0].replace(/[@<>]/g, '') + '` and accept the suggestion:\n\n```' + x.langs[0] + '\n' + cleanSnip(ex[1]) + '\n```'); pg.appendChild(g); }
      }
      // ---- links
      if (docs) pg.appendChild(mk('div', '', `<h2>Official documentation</h2><div class="pg-links">${docs.links.map(([t, u]) => `<button class="pg-btn" data-url="${ESC_H(u)}">${ESC_H(t)} \u2197</button>`).join('')}</div>`));
      host.appendChild(pg);
      EX.colorizeCode && EX.colorizeCode(pg, x.langs && x.langs[0]);
      pg.addEventListener('click', (e) => {
        const u = e.target.closest('[data-url]'); if (u) return EX.invoke('open_url', { url: u.dataset.url }, { quiet: true }).catch(() => {});
        const c = e.target.closest('[data-act="copy"]'); if (c) { const b = c.closest('.as-code'); navigator.clipboard && navigator.clipboard.writeText(b.dataset.raw || b.querySelector('code').textContent); EX.toast('Copied'); }
      });
      pg.querySelectorAll('.as-code').forEach((b) => { b.dataset.raw = b.querySelector('code').textContent; });
    };
  }
  function openDetail(x) {
    const icon = x.icon ? `<i style="--c:${x.color};-webkit-mask-image:url('assets/icons/frameworks/${x.icon}');mask-image:url('assets/icons/frameworks/${x.icon}')"></i>` : `<b style="color:${x.color}">${ESC_H(x.name[0])}</b>`;
    if (!EX.tabs || !EX.tabs.openPage) return;
    EX.tabs.openPage({ id: 'ext:' + x.id, title: x.name.split(' (')[0], icon, render: detailPage(x) });
  }

  /* ------------------------------------------------------------------ completions from installed packs */
  require(['vs/editor/editor.main'], function () {
    const monaco = window.monaco;
    const K = monaco.languages.CompletionItemKind;
    const langs = new Set(PACKS.flatMap((p) => p.langs));
    langs.forEach((lang) => EX.safe(() => {
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['.', '$', ':', '@', '-', '<'],
        provideCompletionItems(model, pos) {
          const w = model.getWordUntilPosition(pos);
          const line = model.getLineContent(pos.lineNumber);
          // include a leading sigil ($state, @click, v-if, :prop) in what gets replaced
          let start = w.startColumn;
          while (start > 1 && /[$@:\-.]/.test(line[start - 2]) && !/\s/.test(line[start - 2] || ' ')) start--;
          const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: Math.min(start, w.startColumn), endColumn: w.endColumn };
          const out = [];
          PACKS.filter((p) => isOn(p.id) && p.langs.includes(lang)).forEach((p) => {
            p.c.forEach(([label, text, doc]) => out.push({
              label, kind: K.Snippet, range, insertText: text,
              insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
              detail: p.name, documentation: doc, sortText: '0' + label,
              filterText: label,
            }));
          });
          return { suggestions: out };
        },
      });
    }, null, 'store completions'));
    PACKS.filter((p) => isOn(p.id)).forEach((p) => (p.id === 'tailwind' ? null : addTypes(p).catch(() => {})));
    const ready = () => { if (EX.editor) applyExtensions(); else setTimeout(ready, 200); };
    ready();
  });

  /* ------------------------------------------------------------------ panel */
  let query = '', filter = 'All';
  const CATS = ['All', 'Installed', ...[...new Set(PACKS.map((p) => p.cat))], 'Toolchains', 'Extensions'];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  view.innerHTML = `
    <div class="sb-head"><span>STORE</span></div>
    <div class="st-search"><svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg><input id="storeQ" placeholder="Search the store" spellcheck="false" /></div>
    <div class="st-chips" id="storeChips"></div>
    <div class="st-list" id="storeList"></div>`;
  const list = view.querySelector('#storeList'), chips = view.querySelector('#storeChips'), q = view.querySelector('#storeQ');
  q.addEventListener('input', () => { query = q.value.trim().toLowerCase(); render(); });
  chips.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { filter = b.dataset.c; render(); if (filter === 'Toolchains') refreshTools(); } });

  function logo(x) {
    if ((x.kind === 'pack' || x.kind === 'tool') && x.icon) {
      const u = EX.store.iconUrl(x);
      return x.mono
        ? `<span class="st-logo mono" style="--c:${x.color}"><i style="-webkit-mask-image:url('${u}');mask-image:url('${u}')"></i></span>`
        : `<span class="st-logo img"><img src="${u}" alt="" draggable="false" /></span>`;
    }
    return `<span class="st-logo" style="--c:${x.color}">${esc(x.name[0])}</span>`;
  }
  function render() {
    chips.innerHTML = CATS.map((c) => `<button data-c="${c}" class="${c === filter ? 'on' : ''}">${c}</button>`).join('');
    const toolOn = (x) => x.kind === 'tool' && !!(toolStatus.get(x.lang) || {}).installed;
    const all = [...PACKS.map((p) => ({ ...p, kind: 'pack' })), ...TOOLS.map((t) => ({ ...t, kind: 'tool', blurb: 'Run files and get real compiler errors.' })), ...EXTS.map((e) => ({ ...e, kind: 'ext', color: '#B79CFF' }))];
    const shown = all.filter((x) => {
      if (filter === 'All' && x.kind === 'tool') return false;
      if (filter === 'Installed' && !(x.kind === 'tool' ? toolOn(x) : isOn(x.id))) return false;
      if (!['All', 'Installed'].includes(filter) && x.cat !== filter) return false;
      return !query || (x.name + ' ' + x.blurb + ' ' + x.cat).toLowerCase().includes(query);
    });
    if (EX.tabs && EX.tabs.refreshPages) EX.tabs.refreshPages();
    if (!shown.length) { list.innerHTML = '<div class="st-empty">Nothing matches.</div>'; return; }
    list.innerHTML = shown.map((x) => {
      const st = x.kind === 'tool' ? toolStatus.get(x.lang) : null;
      const on = x.kind === 'tool' ? !!(st && st.installed) : isOn(x.id), working = busy.has(x.id) || (x.kind === 'tool' && toolsLoading && !st);
      const tags = x.kind === 'tool' ? '<i>RUN</i><i>ERRORS</i>' : x.kind === 'pack' ? x.langs.map((l) => `<i>${l === 'javascript' ? 'JS' : l === 'typescript' ? 'TS' : l === 'html' ? 'HTML' : l === 'python' ? 'PY' : l.toUpperCase()}</i>`).join('') : '<i>EDITOR</i>';
      const n = note.get(x.id);
      return `<div class="st-card${on ? ' on' : ''}" data-id="${x.id}" data-kind="${x.kind}">
        ${logo(x)}
        <div class="st-body"><div class="st-name">${esc(x.name)}<span class="st-tags">${tags}</span></div>
          <div class="st-desc">${esc(x.blurb)}</div>${n ? `<div class="st-note">${esc(n)}</div>` : ''}${x.kind === 'tool' && st ? `<div class="st-note">${on ? esc(((st.found[0] && /\d+(\.\d+)+/.exec(st.found[0].version)) || ['Installed'])[0].replace(/^(\d)/, 'v$1')) : esc('Needs ' + ((st.missing[0] || {}).name || 'a toolchain'))}</div>` : ''}</div>
        <button class="st-btn${on ? ' installed' : ''}" ${working ? 'disabled' : ''}>${x.kind === 'tool' ? (working ? 'Checking…' : !st ? 'Check' : on ? 'Ready' : 'Set up') : working ? 'Installing…' : x.kind === 'ext' ? (on ? 'On' : 'Off') : on ? 'Installed' : 'Install'}</button>
      </div>`;
    }).join('');
  }
  list.addEventListener('click', (e) => {
    if (!e.target.closest('.st-btn')) {
      const c = e.target.closest('.st-card');
      if (c) {
        const k = c.dataset.kind, id = c.dataset.id;
        const x = k === 'pack' ? { ...PACKS.find((p) => p.id === id), kind: 'pack' } : k === 'tool' ? { ...TOOLS.find((t) => t.id === id), kind: 'tool' } : { ...EXTS.find((t) => t.id === id), kind: 'ext', color: '#B79CFF' };
        openDetail(x);
      }
      return;
    }
    const btn = e.target.closest('.st-btn'); if (!btn || btn.disabled) return;
    const card = btn.closest('.st-card'); const id = card.dataset.id;
    if (card.dataset.kind === 'ext') return toggleExt(EXTS.find((x) => x.id === id));
    if (card.dataset.kind === 'tool') { const t = TOOLS.find((x) => x.id === id); return toolStatus.get(t.lang) && toolStatus.get(t.lang).installed ? refreshTools() : setupTool(t); }
    const pack = PACKS.find((x) => x.id === id);
    isOn(id) ? uninstall(pack) : install(pack);
  });
  render();
})();
