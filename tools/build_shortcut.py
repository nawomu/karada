"""配るショートカット EatMoveZ.shortcut を作る(Mac だけ)。
使い方: python3 tools/build_shortcut.py [EatMoveZ] [EMZ](名前を書くと、それだけ)
中身: 送り先のURL(追加するときに本人が貼る) → 今日の歩数を送る → 今日のアクティブエネルギーを送る → いちばん新しい体重を、測った日の日付で送る。
URLは人ごとの合言葉なので、ここにも、できたファイルにも入れない。署名は Apple の shortcuts コマンドがする(中身が Apple に送られる)。"""
import os,plistlib,subprocess,sys,tempfile,uuid
def u(n): return str(uuid.uuid5(uuid.NAMESPACE_URL,'eatmovez/'+n)).upper()
def out(name,uid): return {'OutputName':name,'OutputUUID':uid,'Type':'ActionOutput'}
def att(o): return {'Value':o,'WFSerializationType':'WFTextTokenAttachment'}
def tok(o): return {'Value':{'string':'\ufffc','attachmentsByRange':{'{0, 1}':o}},'WFSerializationType':'WFTextTokenString'}
def txt(s): return {'Value':{'string':s},'WFSerializationType':'WFTextTokenString'}
TODAYONLY=[{'Property':'Start Date','Operator':1002,'Removable':False,'Values':{'Unit':16,'Number':'7'}}]
def find(n,typ,unit,when=TODAYONLY,extra={}):
    return {'WFWorkflowActionIdentifier':'is.workflow.actions.filter.health.quantity','WFWorkflowActionParameters':{'UUID':u('f'+n),
     'WFContentItemFilter':{'Value':{'WFActionParameterFilterPrefix':1,'WFContentPredicateBoundedDate':False,'WFActionParameterFilterTemplates':[
       {'Property':'Type','Operator':4,'Removable':False,'Values':{'Enumeration':{'Value':typ,'WFSerializationType':'WFStringSubstitutableState'}}},*when]},'WFSerializationType':'WFContentPredicateTableTemplate'},
     'WFHKSampleFilteringUnit':unit,**extra}}
def stat(n,op): return {'WFWorkflowActionIdentifier':'is.workflow.actions.statistics','WFWorkflowActionParameters':{'UUID':u('s'+n),'WFStatisticsOperation':op,'Input':att(out('Health Samples',u('f'+n)))}}
def field(k,v): return {'WFItemType':0,'WFKey':txt(k),'WFValue':v}
def post(k,o,more=[]):
    return {'WFWorkflowActionIdentifier':'is.workflow.actions.downloadurl','WFWorkflowActionParameters':{'UUID':u('p'+k),'ShowHeaders':False,'WFURL':tok(out('Text',u('url'))),'WFHTTPMethod':'POST','WFHTTPBodyType':'JSON',
     'WFJSONValues':{'Value':{'WFDictionaryFieldValueItems':[field(k,tok(o)),*more]},'WFSerializationType':'WFDictionaryFieldValue'}}}
# 1つ取れたら、すぐ送る。データの無い種類があると、そこで全部止まるため(シミュレーターで確認)。ある人の多い順に並べる
acts=[
 {'WFWorkflowActionIdentifier':'is.workflow.actions.gettext','WFWorkflowActionParameters':{'UUID':u('url'),'WFTextActionText':''}},
 find('steps','Steps','count'),stat('steps','Sum'),post('steps',out('Calculation Result',u('ssteps'))),
 find('kcal','Active Calories','kcal'),stat('kcal','Sum'),post('kcal',out('Calculation Result',u('skcal'))),
 # 検索には日付の条件を必ず入れる。種類だけにすると、iOS は条件を全部無視して歩数を返す(シミュレーターで確認)。受け口が受け取るのは31日前まで
 # 体重は毎日測るとは限らないので、いちばん新しい1件を、測った日の日付をつけて送る。記録が1件も無い人はここで止まるので、最後に置く
 find('kg','Weight','kg',[{'Property':'Start Date','Operator':1001,'Removable':True,'Values':{'Unit':16,'Number':'30'}}],{'WFContentItemSortProperty':'Start Date','WFContentItemSortOrder':'Latest First','WFContentItemLimitEnabled':True,'WFContentItemLimitNumber':1}),stat('kg','Average'),
 post('kg',out('Calculation Result',u('skg')),[field('date',tok({**out('Health Samples',u('fkg')),'Aggrandizements':[
  {'Type':'WFPropertyVariableAggrandizement','PropertyName':'Start Date'},{'Type':'WFDateFormatVariableAggrandizement','WFDateFormatStyle':'Custom','WFDateFormat':'yyyy-MM-dd','WFISO8601IncludeTime':False}]}))]),
]
Q=[{'ActionIndex':0,'Category':'Parameter','ParameterKey':'WFTextActionText','Text':'EatMoveZの「設定 → iPhoneのヘルスケア」でコピーしたURLを、ここに貼ってください。','DefaultValue':''}]
# 2つ目の EMZ.shortcut:ホーム画面に置くアイコン。EatMoveZ を開き、上の EatMoveZ のショートカットを裏で動かす(阿部さん 2026-12-31「アプリを開いたら、健康アプリからデータを持ってくるようにしたい」)。
#  「App が開いたとき」のオートメーションでは、ホーム画面に置いたページは一覧に出ず、選べない。webapp:// は、同じ住所にほかのアプリのアイコンがあっても、道まで見て選ぶ(どちらもシミュレーター iOS 27.2 で確認)
#  1つにまとめない:もう EatMoveZ を入れた人が、入れ直さずに済む。はじめの許可も、1つ目を動かした時に済ませておける(アイコンから始めると EatMoveZ が前に出て、許可の知らせに気づきにくい)
OPEN='webapp://nawomu.github.io/karada/'
go=[{'WFWorkflowActionIdentifier':'is.workflow.actions.openurl','WFWorkflowActionParameters':{'UUID':u('open'),'WFInput':OPEN}},
 {'WFWorkflowActionIdentifier':'is.workflow.actions.runworkflow','WFWorkflowActionParameters':{'UUID':u('run'),'WFWorkflowName':'EatMoveZ','WFWorkflow':{'workflowName':'EatMoveZ','isSelf':False},'WFShowWorkflow':False}},
 {'WFWorkflowActionIdentifier':'is.workflow.actions.nothing','WFWorkflowActionParameters':{}}] # 返事の文を出してよいか、と聞かれないように、最後は何も渡さない
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
def build(name,acts,ask,glyph):
    w={'WFWorkflowActions':acts,'WFWorkflowImportQuestions':ask,
 'WFWorkflowTypes':[],'WFWorkflowInputContentItemClasses':[],'WFWorkflowOutputContentItemClasses':[],'WFWorkflowHasShortcutInputVariables':False,'WFWorkflowHasOutputFallback':False,
 'WFWorkflowIcon':{'WFWorkflowIconStartColor':4292093695,'WFWorkflowIconGlyphNumber':glyph},'WFWorkflowClientVersion':'2302.0.4','WFWorkflowMinimumClientVersion':900,'WFWorkflowMinimumClientVersionString':'900'}
    with tempfile.TemporaryDirectory() as d:
        raw,done=os.path.join(d,'raw.shortcut'),os.path.join(ROOT,name+'.shortcut')
        with open(raw,'wb') as f: plistlib.dump(w,f,fmt=plistlib.FMT_BINARY)
        for i in range(3): # 署名は、はじめの1回だけ「ファイルが無い」と落ちる事がある
            if subprocess.run(['shortcuts','sign','--mode','anyone','--input',raw,'--output',done]).returncode==0: break
        else: raise SystemExit(name+' の署名ができません')
    print(name+'.shortcut を作りました')
only=sys.argv[1:]
for a in (('EatMoveZ',acts,Q,59808),('EMZ',go,[],59808)):
    if not only or a[0] in only: build(*a)
