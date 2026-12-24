import { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  LayoutDashboard, School, Users, CalendarCheck, BookOpen, ClipboardList,
  GraduationCap, WalletCards, CircleDollarSign, FileBarChart,
  LogOut, Menu, X, Search, Plus, Save, MessageCircle, Download,
  Bell, ChevronRight, TrendingUp, TrendingDown, MoreHorizontal, Eye, EyeOff, Pencil, Trash2
} from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import './App.css';

const configuredApiUrl = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(/\/+$/, '');
const apiBaseUrl = /\/api$/i.test(configuredApiUrl) ? configuredApiUrl : `${configuredApiUrl}/api`;
const api = axios.create({ baseURL: apiBaseUrl });
api.interceptors.request.use(config => {
  const saved = localStorage.getItem('rsa_auth');
  const token = saved ? JSON.parse(saved).token : '';
  if (token) config.headers.Authorization = `Bearer ${token}`;
  else delete config.headers.Authorization;
  return config;
});
api.interceptors.response.use(response=>response,error=>{
  const isLoginRequest=/\/auth\/(login|register)$/.test(error.config?.url||'');
  if(error.response?.status===401&&!isLoginRequest&&localStorage.getItem('rsa_auth')){
    localStorage.removeItem('rsa_auth');
    window.location.reload();
  }
  return Promise.reject(error);
});

function appError(error) {
  if (error.response?.status === 404 && !error.response?.data?.message) {
    return 'API endpoint not found. Check that VITE_API_URL points to your Render API and ends in /api.';
  }
  return error.response?.data?.message || error.message || 'Request failed';
}

function displayUserName(name) {
  return name === 'System Administrator' ? 'Administrator' : name;
}

function resultPdfFileName(assessment) {
  const part=value=>String(value||'').replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/\s+/g,'_').replace(/_+/g,'_').replace(/^_+|_+$/g,'')||'Unknown';
  return `${part(assessment.class_name)}_${part(assessment.subject_name)}_${part(assessment.name)}.pdf`;
}

function PasswordInput({ label, value, onChange, placeholder, autoComplete, minLength, maxLength, required = true }) {
  const [visible, setVisible] = useState(false);
  return (
    <label>{label}
      <span className="password-input-wrap">
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          required={required}
          minLength={minLength}
          maxLength={maxLength}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setVisible(!visible)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          aria-pressed={visible}
        >
          {visible ? <EyeOff size={18} /> : <Eye size={18} />}
        </button>
      </span>
    </label>
  );
}

function localDateString(date=new Date()) {
  const month=String(date.getMonth()+1).padStart(2,'0');
  const day=String(date.getDate()).padStart(2,'0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function normalizeWhatsAppNumber(phone) {
  const digits=String(phone||'').replace(/\D/g,'');
  if(!digits) return '';
  if(digits.startsWith('00')) return digits.slice(2);
  if(digits.startsWith('92')) return digits;
  if(digits.startsWith('0')) return `92${digits.slice(1)}`;
  if(digits.length===10&&digits.startsWith('3')) return `92${digits}`;
  return digits;
}

function emptyStudentForm() {
  return { serial_number: '', roll_number: '', registration_number: '', name: '', father_name: '', guardian_phone: '', student_phone: '', gender: '', class_id: '', subject_ids: [], admission_date: '', address: '', status: 'active' };
}

function App() {
  const [auth, setAuth] = useState(() => {
    const saved = localStorage.getItem('rsa_auth');
    return saved ? JSON.parse(saved) : null;
  });
  const [page, setPage] = useState('Dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [teacherCanUploadResults,setTeacherCanUploadResults]=useState(true);
  const [teacherResultsAccessError,setTeacherResultsAccessError]=useState('');
  useEffect(()=>{
    if(auth?.user.role!=='teacher')return;
    let active=true;
    const refreshUploadAccess=async()=>{
      try{
        const {data}=await api.get('/assessments');
        if(active){
          setTeacherCanUploadResults(data.some(item=>Number(item.active_student_count)>0&&Number(item.entered_result_count)<Number(item.active_student_count)));
          setTeacherResultsAccessError('');
        }
      }catch(e){
        if(active){
          setTeacherCanUploadResults(true);
          setTeacherResultsAccessError(appError(e));
        }
      }
    };
    refreshUploadAccess();
    window.addEventListener('teacher-results-updated',refreshUploadAccess);
    return ()=>{
      active=false;
      window.removeEventListener('teacher-results-updated',refreshUploadAccess);
    };
  },[auth?.user.role]);

  if (!auth) return <Login onLogin={setAuth} />;

  const adminItems = [
    ['Dashboard', LayoutDashboard], ['Classes', School], ['Students', Users],
    ['Attendance', CalendarCheck], ['Subjects', BookOpen], ['Test', ClipboardList], ['Results', FileBarChart],
    ['Teachers', GraduationCap], /* ['Fees', WalletCards], ['Income & Expenses', CircleDollarSign], */
    ['Report', FileBarChart]
  ];
  const teacherItems = [
    ['Dashboard', LayoutDashboard], ['My Classes', School], ['Upload Results', ClipboardList],
    ['My Results', FileBarChart], ['My Profile', Users]
  ];
  const items = auth.user.role === 'admin' ? adminItems : teacherItems.filter(([label])=>label!=='Upload Results'||teacherCanUploadResults);
  const visiblePage=auth.user.role==='teacher'&&page==='Upload Results'&&!teacherCanUploadResults?'My Results':page;

  const logout = () => {
    localStorage.removeItem('rsa_auth');
    setAuth(null);
  };
  const updateAuthUser=updates=>{
    const updatedAuth={...auth,user:{...auth.user,...updates}};
    localStorage.setItem('rsa_auth',JSON.stringify(updatedAuth));
    setAuth(updatedAuth);
  };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="brand">
          <img src="/logo.png" alt="Institution logo" />
          <div><strong>LMS Rising Star Academy</strong><span>School Management</span></div>
          <button className="mobile-close" onClick={() => setSidebarOpen(false)}><X size={18}/></button>
        </div>
        <nav>
          {items.map(([label, Icon]) => (
            <button key={label} className={visiblePage === label ? 'active' : ''} onClick={() => { setPage(label); setSidebarOpen(false); }}>
              <Icon size={19}/><span>{label}</span>
            </button>
          ))}
        </nav>
        <button className="logout" onClick={logout}><LogOut size={19}/><span>Logout</span></button>
      </aside>
      {sidebarOpen && <button className="scrim" aria-label="Close menu" onClick={() => setSidebarOpen(false)} />}
      <main>
        <header className="topbar">
          <button className="menu-button" onClick={() => setSidebarOpen(true)}><Menu size={21}/></button>
          <div className="page-title"><span>{auth.user.role === 'admin' ? 'Admin Panel' : 'Teacher Panel'}</span><strong>{visiblePage}</strong></div>
          <div className="top-actions">
            <button className="icon-button"><Bell size={18}/><i /></button>
            <div className="user-profile"><div className="avatar">{displayUserName(auth.user.name)?.charAt(0) || 'U'}</div><span>{displayUserName(auth.user.name)}</span></div>
          </div>
        </header>
        <div className="content">
          {auth.user.role==='teacher'&&teacherResultsAccessError&&<div className="alert error" role="alert">{teacherResultsAccessError}</div>}
          {visiblePage === 'Dashboard' && <Dashboard role={auth.user.role} />}
          {visiblePage === 'Classes' && <Classes />}
          {visiblePage === 'Students' && <Students />}
          {visiblePage === 'Attendance' && <Attendance />}
          {visiblePage === 'Subjects' && <Subjects />}
          {visiblePage === 'Test' && <Assessments />}
          {visiblePage === 'Results' && <TeacherResults adminView />}
          {visiblePage === 'Teachers' && <Teachers />}
          {/* page === 'Fees' && <Fees /> */}
          {/* visiblePage === 'Income & Expenses' && <FinancialManagement /> */}
          {visiblePage === 'Report' && <FinancialReports />}
          {visiblePage === 'My Classes' && <TeacherClasses />}
          {visiblePage === 'Upload Results' && <TeacherResults />}
          {visiblePage === 'My Results' && <TeacherMyResults />}
          {visiblePage === 'My Profile' && <Profile user={auth.user} onUserUpdated={updateAuthUser} />}
        </div>
      </main>
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [registration, setRegistration] = useState({ name: '', username: '', email: '', password: '', confirmPassword: '' });
  const [isCreatingAccount, setIsCreatingAccount] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const submit = async (event) => {
    event.preventDefault();
    setLoading(true); setError('');
    setMessage('');
    try {
      if (isCreatingAccount) {
        if (registration.password !== registration.confirmPassword) {
          setError('Passwords do not match');
          return;
        }
        await api.post('/auth/register', {
          name: registration.name,
          username: registration.username,
          email: registration.email,
          password: registration.password
        });
        setUsername(registration.username.trim().toLowerCase());
        setPassword('');
        setRegistration({ name: '', username: '', email: '', password: '', confirmPassword: '' });
        setIsCreatingAccount(false);
        setMessage('Account created. Sign in with your username or email.');
        return;
      }
      const { data } = await api.post('/auth/login', { username, password });
      const value = { token: data.token, user: data.user };
      localStorage.setItem('rsa_auth', JSON.stringify(value));
      onLogin(value);
    } catch (e) { setError(appError(e)); }
    finally { setLoading(false); }
  };
  return (
    <div className="login-page">
      <div className="login-brand"><img src="/logo.png" alt="LMS Rising Star Academy logo"/><div><b>LMS Rising Star Academy</b><span>Learn • Lead • Serve</span></div></div>
      <form className="login-card" onSubmit={submit}>
        <div className="login-heading">
          <span>{isCreatingAccount ? 'Join LMS Rising Star Academy' : 'Welcome back'}</span>
          <h1>{isCreatingAccount ? 'Create Teacher Account' : 'Sign in to LMS Rising Star Academy'}</h1>
          <p>{isCreatingAccount ? 'Create an account to access the LMS as a teacher' : 'Enter your credentials to continue'}</p>
        </div>
        {error && <div className="alert error">{error}</div>}
        {message && <div className="alert success">{message}</div>}
        {isCreatingAccount ? (
          <>
            <label>Full Name<input value={registration.name} onChange={e => setRegistration({ ...registration, name: e.target.value })} placeholder="Enter your full name" autoComplete="name" required maxLength={150} autoFocus /></label>
            <label>Username<input value={registration.username} onChange={e => setRegistration({ ...registration, username: e.target.value })} placeholder="Choose a username" autoComplete="username" required minLength={3} maxLength={100} pattern="[A-Za-z0-9._-]+" /></label>
            <label>Email<input type="email" value={registration.email} onChange={e => setRegistration({ ...registration, email: e.target.value })} placeholder="Enter your email" autoComplete="email" required maxLength={150} /></label>
            <PasswordInput label="Password" value={registration.password} onChange={e => setRegistration({ ...registration, password: e.target.value })} placeholder="At least 8 characters" autoComplete="new-password" minLength={8} />
            <PasswordInput label="Confirm Password" value={registration.confirmPassword} onChange={e => setRegistration({ ...registration, confirmPassword: e.target.value })} placeholder="Enter password again" autoComplete="new-password" minLength={8} />
          </>
        ) : (
          <>
            <label>Email or Username<input value={username} onChange={e => setUsername(e.target.value)} placeholder="Enter email or username" autoComplete="username" autoFocus required /></label>
            <PasswordInput label="Password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Enter password" autoComplete="current-password" />
          </>
        )}
        <button className="primary full" disabled={loading}>{loading ? (isCreatingAccount ? 'Creating account...' : 'Signing in...') : (isCreatingAccount ? 'Create Account' : 'Sign In')}<ChevronRight size={17}/></button>
        <button type="button" className="secondary full login-switch" disabled={loading} onClick={() => { setIsCreatingAccount(!isCreatingAccount); setError(''); setMessage(''); }}>
          {isCreatingAccount ? 'Already have an account? Sign In' : 'Create Account'}
        </button>
      </form>
    </div>
  );
}

function Dashboard({ role }) {
  const [data, setData] = useState(null);
  useEffect(() => {
    if (role === 'admin') api.get('/dashboard').then(r => setData(r.data)).catch(() => setData(null));
  }, [role]);
  if (role !== 'admin') return <div className="teacher-welcome"><div><span>Welcome back</span><h1>Teacher Dashboard</h1><p>Manage your assigned classes and results.</p></div></div>;
  if (!data) return <Loading />;
  const cards = [
    ['Total Students', data.students, Users, 'blue'], ['Total Classes', data.classes, School, 'purple'],
    ['Total Teachers', data.teachers, GraduationCap, 'orange'], ['Present Today', data.present_today, CalendarCheck, 'green'],
    ['Absent Today', data.absent_today, Users, 'red'], /* ['Fee Collected', data.fees_received, WalletCards, 'teal'], */
  ];
  const chart = (data.monthlyFees || []).map((item, i) => ({ name:item.month_name, fees:Number(item.total), expenses:Number(data.monthlyExpenses?.[i]?.total || 0) }));
  return (
    <>
      <div className="welcome-row"><div><span>Overview</span><h1>Good morning, Administrator</h1></div><button className="primary"><Download size={17}/> Generate Report</button></div>
      <div className="stat-grid">
        {cards.map(([title,value,Icon,color]) => <div className="stat-card" key={title}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{title}</span><strong>{Number(value).toLocaleString()}</strong></div><MoreHorizontal size={18}/></div>)}
      </div>
      <div className="dashboard-grid">
        <section className="panel chart-panel"><div className="panel-head"><div><span>Financial overview</span><h3>Income & expenses</h3></div><select><option>Last 6 months</option></select></div>
          <ResponsiveContainer width="100%" height={260}><BarChart data={chart} barGap={8}><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="name" axisLine={false} tickLine={false}/><YAxis axisLine={false} tickLine={false}/><Tooltip/><Bar dataKey="fees" fill="#3157d5" radius={[5,5,0,0]}/><Bar dataKey="expenses" fill="#f7a35c" radius={[5,5,0,0]}/></BarChart></ResponsiveContainer>
        </section>
        {/* <section className="panel finance-panel"><div className="panel-head"><div><span>Financial summary</span><h3>Balance</h3></div></div>
          <div className="balance"><span>Available Balance</span><strong>PKR {Number(data.available_balance).toLocaleString()}</strong></div>
          <div className="finance-line"><span><i className="dot green"/><b>Income</b></span><strong>PKR {Number(data.other_income).toLocaleString()}</strong></div>
          <div className="finance-line"><span><i className="dot orange"/><b>Total Expenses</b></span><strong>PKR {Number(data.expenses).toLocaleString()}</strong></div>
        </section> */}
      </div>
      <section className="panel"><div className="panel-head"><div><span>Latest activity</span><h3>Recent student registrations</h3></div></div>
        <Table headers={['Student','Roll Number','Class','Registered']} rows={(data.recentStudents||[]).map(s=>[s.name,s.roll_number,s.class_name||'—',new Date(s.created_at).toLocaleDateString()])}/>
      </section>
    </>
  );
}

function Loading(){ return <div className="loading"><span/><span/><span/></div>; }

function Table({headers,rows,actions}) {
  return <div className="table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}{actions&&<th>Actions</th>}</tr></thead><tbody>{rows.length ? rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell}</td>)}{actions&&<td>{actions(row,i)}</td>}</tr>) : <tr><td className="empty" colSpan={headers.length+(actions?1:0)}>No records found</td></tr>}</tbody></table></div>;
}

function FormModal({title,children,onClose,onSubmit}) {
  return <div className="modal-backdrop"><form className="modal" onSubmit={onSubmit}><div className="modal-head"><h3>{title}</h3><button type="button" onClick={onClose}><X size={18}/></button></div><div className="form-grid">{children}</div><div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Cancel</button><button className="primary"><Save size={16}/>Save</button></div></form></div>;
}

function Classes(){
  const [rows,setRows]=useState([]);
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(null);
  const [form,setForm]=useState({name:'',section:''});
  const [search,setSearch]=useState('');
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);
    try{const {data}=await api.get('/classes');setRows(data);setError('');}
    catch(e){setRows([]);setError(appError(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{load();},[load]);
  const openNew=()=>{setEditing(null);setForm({name:'',section:''});setError('');setOpen(true);};
  const editClass=classItem=>{setEditing(classItem.id);setForm({name:classItem.name||'',section:classItem.section||''});setError('');setOpen(true);};
  const closeForm=()=>{setOpen(false);setEditing(null);setForm({name:'',section:''});setError('');};
  const submit=async e=>{
    e.preventDefault();
    const payload={name:form.name.trim(),section:form.section.trim()};
    try{
      if(editing) await api.put(`/classes/${editing}`,payload);
      else await api.post('/classes',payload);
      closeForm();
      await load();
    }catch(e){setError(appError(e));}
  };
  const deleteClass=async classItem=>{
    if(!window.confirm(`Permanently delete class "${classItem.name}"${classItem.section?` (${classItem.section})`:''}? Student profiles will be kept, but they will be unassigned from this class.`))return;
    try{await api.delete(`/classes/${classItem.id}`);setError('');await load();}
    catch(e){setError(appError(e));}
  };
  const filteredRows=rows
    .filter(classItem=>`${classItem.name} ${classItem.section||''}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a,b)=>{
      const nameA=String(a.name||'').trim();
      const nameB=String(b.name||'').trim();
      const yearA=/\byear\b/i.test(nameA);
      const yearB=/\byear\b/i.test(nameB);
      if(yearA!==yearB)return yearA?1:-1;
      const numberA=Number(nameA.match(/^\d+/)?.[0]||0);
      const numberB=Number(nameB.match(/^\d+/)?.[0]||0);
      if(numberA!==numberB)return numberA-numberB;
      return nameA.localeCompare(nameB,undefined,{numeric:true,sensitivity:'base'});
    });
  const totalStudents=rows.reduce((total,classItem)=>total+Number(classItem.student_count||0),0);
  const summaries=[
    {label:'Active classes',value:rows.length,Icon:School,color:'blue'},
    {label:'Active students',value:totalStudents,Icon:Users,color:'green'},
    {label:'Sections configured',value:rows.filter(classItem=>classItem.section).length,Icon:BookOpen,color:'purple'}
  ];
  const tableRows=filteredRows.map(classItem=>[
    <div className="class-name-cell" key={`name-${classItem.id}`}><strong>{classItem.name}</strong><span>Academic class</span></div>,
    classItem.section?<span className="class-section" key={`section-${classItem.id}`}>{classItem.section}</span>:<span className="class-muted" key={`section-${classItem.id}`}>Not assigned</span>,
    <span className="class-count" key={`students-${classItem.id}`}><Users size={15}/><strong>{Number(classItem.student_count||0)}</strong><span>{Number(classItem.student_count||0)===1?'student':'students'}</span></span>,
    <span className="class-status" key={`status-${classItem.id}`}>{classItem.active?'Active':'Inactive'}</span>,
    <div className="action-buttons class-actions" key={`actions-${classItem.id}`}>
      <button className="table-action icon-only" title="Edit" aria-label="Edit class" onClick={()=>editClass(classItem)}><Pencil size={14}/></button>
      <button className="table-action danger icon-only" title="Delete" aria-label="Delete class" onClick={()=>deleteClass(classItem)}><Trash2 size={14}/></button>
    </div>
  ]);
  return <>
    <PageHeader title="Class Management" subtitle="Organize academic classes, sections, and student rosters" action="Add Class" onAction={openNew}/>
    {error&&!open&&<div className="alert error" role="alert">{error}</div>}
    <div className="stat-grid class-summary">{summaries.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    {open&&<FormModal title={editing?'Edit Class':'Add Class'} onClose={closeForm} onSubmit={submit}>
      {error&&<div className="full-field alert error" role="alert">{error}</div>}
      <label>Class name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required maxLength={100} placeholder="e.g. Class 10"/></label>
      <label>Section<input value={form.section} onChange={e=>setForm({...form,section:e.target.value})} maxLength={50} placeholder="e.g. A"/></label>
      <div className="full-field class-form-hint">Use a clear class name. Section is optional.</div>
    </FormModal>}
    <section className="panel class-list-panel">
      <div className="class-list-head"><div><span>Academic structure</span><h3>Classes and sections</h3><p>{rows.length} active {rows.length===1?'class':'classes'} in your school</p></div><label className="class-search"><Search size={16}/><input aria-label="Search classes" type="search" placeholder="Search class or section" value={search} onChange={e=>setSearch(e.target.value)}/></label></div>
      {loading?<div className="class-empty">Loading classes...</div>:!rows.length?<div className="class-empty">No active classes yet. Add a class to start organizing your student roster.</div>:!filteredRows.length?<div className="class-empty">No classes match “{search}”. Try another class name or section.</div>:<Table headers={['Class','Section','Students','Status','Actions']} rows={tableRows}/>}
    </section>
  </>;
}

function Students(){
  const [rows,setRows]=useState([]);
  const [classes,setClasses]=useState([]);
  const [subjects,setSubjects]=useState([]);
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(null);
  const [search,setSearch]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(false);
  const [feeStatusStudent,setFeeStatusStudent]=useState(null);
  const [feeStatus,setFeeStatus]=useState(null);
  const [feeStatusLoading,setFeeStatusLoading]=useState(false);
  const [feeStatusError,setFeeStatusError]=useState('');
  const [form,setForm]=useState(emptyStudentForm);
  const load=(status=statusFilter,searchTerm=search)=>{
    setLoading(true);
    setRows([]);
    setError('');
    return api.get('/students',{params:{search:searchTerm.trim()||undefined,status:status||undefined}})
      .then(r=>{setRows(r.data);setError('');})
      .catch(e=>{setRows([]);setError(appError(e));})
      .finally(()=>setLoading(false));
  };
  useEffect(()=>{
    load();
    Promise.all([api.get('/classes'),api.get('/subjects')])
      .then(([classResponse,subjectResponse])=>{setClasses(classResponse.data);setSubjects(subjectResponse.data);})
      .catch(e=>setError(appError(e)));
  },[]);
  const openModal=async()=>{
    try{
      const r=await api.post('/students/next-identifiers');
      setForm({...emptyStudentForm(),...r.data,admission_date:localDateInputValue()});
      setEditing(null);setError('');setOpen(true);
    }catch(e){setError(appError(e));}
  };
  const editStudent=student=>{
    setEditing(student.id);setError('');
    setForm({serial_number:student.serial_number||'',roll_number:student.roll_number||'',registration_number:student.registration_number||student.roll_number||'',name:student.name||'',father_name:student.father_name||'',guardian_phone:student.guardian_phone||'',student_phone:student.student_phone||'',gender:student.gender||'',class_id:student.class_id?String(student.class_id):'',subject_ids:(student.subject_ids||[]).map(Number),admission_date:student.admission_date?String(student.admission_date).slice(0,10):'',address:student.address||'',status:student.status||'active'});
    setOpen(true);
  };
  const closeForm=()=>{setOpen(false);setEditing(null);setError('');};
  const submit=async e=>{
    e.preventDefault();
    const payload={...form,class_id:Number(form.class_id)||null,subject_ids:form.subject_ids.map(Number)};
    try{
      if(editing) await api.put(`/students/${editing}`,payload);
      else await api.post('/students',payload);
      closeForm();
      await load();
    }catch(e){setError(appError(e));}
  };
  const deleteStudent=async student=>{
    if(!window.confirm(`Permanently delete "${student.name}" and all of this student's linked data? This action cannot be undone.`))return;
    try{await api.delete(`/students/${student.id}`);await load();setError('');}
    catch(e){setError(appError(e));}
  };
  const showFeeStatus=async student=>{
    setFeeStatusStudent(student);setFeeStatus(null);setFeeStatusError('');setFeeStatusLoading(true);
    try{const {data}=await api.get(`/students/${student.id}/fee-status`);setFeeStatus(data);}
    catch(e){setFeeStatusError(appError(e));}
    finally{setFeeStatusLoading(false);}
  };
  const totalMonthlyFees=rows.reduce((total,student)=>total+Number(student.monthly_fee||0),0);
  const visibleStatus=statusFilter||'all';
  const assignedSubjects=subjects.filter(subject=>(subject.classIds||[]).map(Number).includes(Number(form.class_id)));
  const selectedSubjectIds=form.subject_ids.map(Number);
  const allSubjectsSelected=assignedSubjects.length>0&&assignedSubjects.every(subject=>selectedSubjectIds.includes(Number(subject.id)));
  const toggleStudentSubject=subjectId=>setForm(current=>({...current,subject_ids:current.subject_ids.includes(subjectId)?current.subject_ids.filter(id=>id!==subjectId):[...current.subject_ids,subjectId]}));
  const toggleAllStudentSubjects=()=>setForm(current=>({...current,subject_ids:allSubjectsSelected?[]:assignedSubjects.map(subject=>Number(subject.id))}));
  const studentRows=rows.map(student=>{
    const statusLabel={active:'Active',inactive:'Inactive',completed:'Completed'}[student.status]||student.status;
    const studentSubjects=subjects.filter(subject=>(student.subject_ids||[]).map(Number).includes(Number(subject.id)));
    return [
      <div className="student-name-cell" key={`name-${student.id}`}><span>{student.name?.charAt(0)?.toUpperCase()||'S'}</span><div><strong>{student.name}</strong><small>Roll {student.roll_number||'—'}</small></div></div>,
      <div className="student-guardian-cell" key={`guardian-${student.id}`}><strong>{student.father_name||'—'}</strong><small>Guardian</small></div>,
      <span className="student-class-tag" key={`class-${student.id}`}>{student.class_name||'Not assigned'}</span>,
      studentSubjects.length?<div className="student-subject-tags" key={`subjects-${student.id}`}>{studentSubjects.map(subject=><span key={subject.id}>{subject.name}</span>)}</div>:<span className="student-subjects-empty" key={`subjects-${student.id}`}>No subjects selected</span>,
      <div className="student-contact-cell" key={`contact-${student.id}`}><span><small>Guardian</small>{student.guardian_phone||'—'}</span><span><small>Student</small>{student.student_phone||'—'}</span></div>,
      <span className={`student-status ${student.status||''}`} key={`status-${student.id}`}>{statusLabel}</span>,
      <div className="action-buttons student-actions" key={`actions-${student.id}`}>
        <button className="table-action icon-only" title="Edit" aria-label={`Edit ${student.name}`} onClick={()=>editStudent(student)}><Pencil size={14}/></button>
        <button className="table-action danger icon-only" title="Delete permanently" aria-label={`Delete ${student.name} permanently`} onClick={()=>deleteStudent(student)}><Trash2 size={14}/></button>
      </div>
    ];
  });
  return <>
    <PageHeader title="Student Registration" subtitle="Manage student profiles, contacts, fees, and enrollment status" action="Register Student" onAction={openModal}/>
    {error&&!open&&<div className="alert error" role="alert">{error}</div>}
    <div className="student-overview">
      <div><span>Students in view</span><strong>{rows.length}</strong><small>{visibleStatus==='all'?'All statuses':`${visibleStatus.charAt(0).toUpperCase()+visibleStatus.slice(1)} students`}</small></div>
      {/* <div><span>Monthly fees in view</span><strong>PKR {totalMonthlyFees.toLocaleString()}</strong><small>Total from the records currently shown</small></div> */}
    </div>
    <form className="student-toolbar" onSubmit={e=>{e.preventDefault();load(statusFilter,search);}}>
      <label className="student-search"><Search size={17}/><input type="search" aria-label="Search students" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Name, roll, guardian, phone, or class"/></label>
      <label className="student-status-filter"><span>Status</span><select aria-label="Filter students by status" value={statusFilter} onChange={e=>{setStatusFilter(e.target.value);load(e.target.value,search);}}><option value="active">Active</option><option value="inactive">Inactive</option><option value="completed">Completed</option><option value="">All statuses</option></select></label>
      <button className="primary student-search-button" type="submit" disabled={loading}><Search size={15}/>{loading?'Searching...':'Search'}</button>
      {(search||statusFilter!=='')&&<button className="secondary" type="button" disabled={loading} onClick={()=>{setSearch('');setStatusFilter('');load('','');}}>Reset</button>}
    </form>
    {feeStatusStudent&&<FeeStatusModal student={feeStatusStudent} data={feeStatus} loading={feeStatusLoading} error={feeStatusError} onClose={()=>{setFeeStatusStudent(null);setFeeStatus(null);setFeeStatusError('');}}/>}
    {open&&<FormModal title={editing?'Edit Student':'Register Student'} onClose={closeForm} onSubmit={submit}>
      {error&&<div className="full-field alert error" role="alert">{error}</div>}
      <label>Roll Number<input value={form.roll_number} onChange={e=>setForm({...form,roll_number:e.target.value})}/></label>
      <label>Student Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required/></label>
      <label>Father/Guardian Name<input value={form.father_name} onChange={e=>setForm({...form,father_name:e.target.value})}/></label>
      <label>Guardian Phone<input inputMode="numeric" value={form.guardian_phone} onChange={e=>setForm({...form,guardian_phone:e.target.value.replace(/\D/g,'')})} placeholder="e.g. 03001234567" maxLength={30}/></label>
      <label>Student Phone<input inputMode="numeric" value={form.student_phone} onChange={e=>setForm({...form,student_phone:e.target.value.replace(/\D/g,'')})} maxLength={30}/></label>
      <label>Gender<select value={form.gender} onChange={e=>setForm({...form,gender:e.target.value})}><option value="">Select</option><option>Male</option><option>Female</option></select></label>
      <label>Class<select value={form.class_id} onChange={e=>setForm({...form,class_id:e.target.value,subject_ids:[]})} required><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
      {form.class_id&&<div className="full-field student-class-subjects"><strong>Subjects</strong>{assignedSubjects.length?<div className="check-grid">
        <label><input type="checkbox" checked={allSubjectsSelected} onChange={toggleAllStudentSubjects}/>Select all</label>
        {assignedSubjects.map(subject=><label key={subject.id}><input type="checkbox" checked={selectedSubjectIds.includes(Number(subject.id))} onChange={()=>toggleStudentSubject(Number(subject.id))}/>{subject.name}</label>)}
      </div>:<p>No subjects assigned to this class.</p>}</div>}
      <label>Status<select value={form.status} onChange={e=>setForm({...form,status:e.target.value})}><option value="active">Active</option><option value="inactive">Inactive</option><option value="completed">Completed</option></select></label>
      <label>Admission Date<input type="date" value={form.admission_date} onChange={e=>setForm({...form,admission_date:e.target.value})}/></label>
      <label className="full-field">Address<input value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>
    </FormModal>}
    <section className="panel student-directory">
      <div className="student-directory-head"><div><span>Student directory</span><h3>Enrolled students</h3></div><span>{rows.length} record{rows.length===1?'':'s'}{loading?' · Updating':''}</span></div>
      {loading&&!rows.length?<div className="student-empty">Loading student records...</div>:error&&!rows.length?<div className="student-empty">Student records could not be loaded.</div>:!rows.length?<div className="student-empty">No students match the current filters. Adjust the search or register a student.</div>:<Table headers={['Student','Guardian','Class','Subjects','Contact numbers','Status','Actions']} rows={studentRows}/>}
    </section>
  </>;
}

function FeeStatusModal({student,data,loading,error,onClose}){
  return <div className="modal-backdrop"><section className="modal" role="dialog" aria-modal="true" aria-labelledby="fee-status-title">
    <div className="modal-head"><h3 id="fee-status-title">Fee Status — {student.name}</h3><button type="button" onClick={onClose}><X size={18}/></button></div>
    <div className="fee-history-content">
      {error&&<div className="alert error">{error}</div>}
      {loading?<div className="fee-history-loading">Loading payment history...</div>:data&&<>
        <div className="fee-history-summary"><div><span>Payments made</span><strong>{data.paymentCount}</strong></div><div><span>Total paid</span><strong>PKR {Number(data.totalPaid).toLocaleString()}</strong></div></div>
        <Table headers={['Payment Date','Month','Amount','Method']} rows={data.payments.map(payment=>[String(payment.payment_date).slice(0,10),payment.month||'—',`PKR ${Number(payment.amount).toLocaleString()}`,payment.payment_method||'—'])}/>
      </>}
    </div>
    <div className="modal-actions"><button type="button" className="secondary" onClick={onClose}>Close</button></div>
  </section></div>;
}

function localDateInputValue(){
  const today=new Date();
  return `${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}-${String(today.getDate()).padStart(2,'0')}`;
}

function Attendance(){
  const [classes,setClasses]=useState([]); const [classId,setClassId]=useState(''); const [date,setDate]=useState(localDateInputValue); const [rows,setRows]=useState([]); const [saveStates,setSaveStates]=useState({}); const [error,setError]=useState(''); const [loading,setLoading]=useState(false); const [search,setSearch]=useState('');
  useEffect(()=>{api.get('/classes').then(r=>setClasses(r.data)).catch(e=>setError(appError(e)));},[]);
  const load=useCallback(async signal=>{if(!classId){setRows([]);setLoading(false);return;}setLoading(true);try{const {data}=await api.get('/attendance',{params:{classId,date},signal});if(!signal.aborted){setRows(data.map(x=>({...x,status:x.status||''})));setError('');}}catch(e){if(!axios.isCancel(e)){setRows([]);setError(appError(e));}}finally{if(!signal.aborted)setLoading(false);}},[classId,date]);
  useEffect(()=>{const controller=new AbortController();load(controller.signal);return()=>controller.abort();},[load]);
  const anySaving=Object.values(saveStates).some(state=>state==='saving');
  const changeClass=value=>{setRows([]);setSaveStates({});setError('');setLoading(Boolean(value));setClassId(value);};
  const changeDate=value=>{setRows([]);setSaveStates({});setError('');setLoading(Boolean(classId));setDate(value);};
  const markStatus=async(student,status)=>{
    const previousStatus=student.status;
    const previousSaveState=saveStates[student.id];
    setRows(current=>current.map(row=>row.id===student.id?{...row,status}:row));
    setSaveStates(current=>({...current,[student.id]:'saving'}));
    setError('');
    try{
      const {data}=await api.post('/attendance',{classId,date,records:[{student_id:student.id,status}]});
      const savedRecord=data.records?.find(record=>Number(record.student_id)===Number(student.id));
      if(savedRecord?.marked_at){
        setRows(current=>current.map(row=>row.id===student.id?{...row,marked_at:savedRecord.marked_at}:row));
      }else{
        setError('Attendance was saved, but its marking time was not returned.');
      }
      setSaveStates(current=>({...current,[student.id]:'saved'}));
      window.setTimeout(()=>setSaveStates(current=>{
        if(current[student.id]!=='saved')return current;
        const next={...current};
        delete next[student.id];
        return next;
      }),2500);
    }catch(requestError){
      setRows(current=>current.map(row=>row.id===student.id?{...row,status:previousStatus}:row));
      setSaveStates(current=>{
        const next={...current};
        if(previousSaveState)next[student.id]=previousSaveState;
        else delete next[student.id];
        return next;
      });
      setError(appError(requestError));
    }
  };
  const selectedClass=classes.find(c=>String(c.id)===String(classId));
  const totals=rows.reduce((counts,row)=>({...counts,[row.status||'unmarked']:counts[row.status||'unmarked']+1}),{present:0,absent:0,leave:0,unmarked:0});
  const filteredRows=rows.filter(row=>`${row.roll_number} ${row.name}`.toLowerCase().includes(search.trim().toLowerCase()));
  const attendanceRows=filteredRows.map(r=>{
    const phone=normalizeWhatsAppNumber(r.guardian_phone);
    const statusLabel={present:'Present',absent:'Absent',leave:'Leave'}[r.status];
    const rowSaveState=saveStates[r.id];
    const text=statusLabel
      ?`Assalam-o-Alaikum ${r.father_name||'Guardian'}, attendance for ${r.name} (Roll ${r.roll_number}) was marked ${statusLabel} on ${date} at ${r.marked_at||'a time that was not recorded'}. - LMS Rising Star Academy`
      :`Assalam-o-Alaikum ${r.father_name||'Guardian'}, attendance for ${r.name} (Roll ${r.roll_number}) on ${date} has not been marked yet. - LMS Rising Star Academy`;
    const whatsappUrl=phone?`https://wa.me/${phone}?text=${encodeURIComponent(text)}`:'';
    const whatsappButton=whatsappUrl
      ? <a className="whatsapp-reminder attendance-whatsapp" href={whatsappUrl} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp attendance report for ${r.name}`}><MessageCircle size={14}/>WhatsApp</a>
      : <button type="button" className="whatsapp-reminder attendance-whatsapp" onClick={()=>setError(`Guardian phone number is missing for ${r.name}`)} title="Guardian phone number missing"><MessageCircle size={14}/>WhatsApp</button>;
    return [r.roll_number,<div className="attendance-student"><span>{r.name?.charAt(0)?.toUpperCase()||'S'}</span><strong>{r.name}</strong></div>,r.father_name||'—',<div className="status-options">{['present','absent','leave'].map(s=><button type="button" key={s} className={r.status===s?`status ${s}`:'status'} aria-label={`Mark ${s}`} title={s[0].toUpperCase()+s.slice(1)} aria-pressed={r.status===s} disabled={rowSaveState==='saving'} onClick={()=>markStatus(r,s)}>{s[0].toUpperCase()}</button>)}{rowSaveState&&<span className={`attendance-save-state ${rowSaveState}`} role="status" aria-live="polite">{rowSaveState==='saving'?'Saving...':'Saved'}</span>}</div>,whatsappButton];
  });
  return <>
    <PageHeader title="Daily Attendance" subtitle="Record class attendance and share updates with guardians"/>
    <div className="attendance-toolbar">
      <label><span>Class</span><select aria-label="Select class" value={classId} disabled={anySaving} onChange={e=>changeClass(e.target.value)}><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}{c.section?` - ${c.section}`:''}</option>)}</select></label>
      <label><span>Attendance date</span><input aria-label="Attendance date" type="date" value={date} disabled={anySaving} onChange={e=>changeDate(e.target.value)}/></label>
      <div className="attendance-save-note"><Save size={15}/><span>Status saves automatically when selected</span></div>
    </div>
    {error&&<div className="alert error" role="alert">{error}</div>}
    <div className="attendance-summary">
      {[['Total students',rows.length,'total'],['Present',totals.present,'present'],['Absent',totals.absent,'absent'],['Leave',totals.leave,'leave'],['Not marked',totals.unmarked,'unmarked']].map(([label,value,tone])=><div className={`attendance-stat ${tone}`} key={tone}><span>{label}</span><strong>{value}</strong></div>)}
    </div>
    <section className="panel attendance-panel">
      <div className="attendance-table-head">
        <div><span>Class roster</span><h3>{selectedClass?`${selectedClass.name}${selectedClass.section?` - ${selectedClass.section}`:''}`:'Attendance records'}</h3></div>
        <div className="attendance-roster-tools"><span>{filteredRows.length} of {rows.length} students</span><div className="attendance-search"><Search size={16}/><input aria-label="Search students" placeholder="Search name or roll" value={search} onChange={e=>setSearch(e.target.value)}/></div></div>
      </div>
      <div className="attendance-legend"><span>Choose a status to save attendance</span><div><span><b>P</b> Present</span><span><b>A</b> Absent</span><span><b>L</b> Leave</span></div></div>
      {loading?<div className="attendance-empty">Loading class attendance...</div>:!classId?<div className="attendance-empty">Select a class and date to view the student roster.</div>:!rows.length?<div className="attendance-empty">No active students found in this class.</div>:!filteredRows.length?<div className="attendance-empty">No students match this search.</div>:<Table headers={['Roll','Student','Guardian Name','Status','WhatsApp Report']} rows={attendanceRows}/>}
    </section>
  </>;
}

function Subjects(){
  const [rows,setRows]=useState([]);
  const [classes,setClasses]=useState([]);
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(null);
  const [form,setForm]=useState({name:'',classIds:[]});
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState('');
  const [subjectFilter,setSubjectFilter]=useState('');
  const [classFilter,setClassFilter]=useState('');
  const load=useCallback(async()=>{
    setLoading(true);
    try{const {data}=await api.get('/subjects');setRows(data);setError('');}
    catch(e){setRows([]);setError(appError(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{
    load();
    api.get('/classes').then(r=>setClasses(r.data)).catch(e=>setError(appError(e)));
  },[load]);
  const closeForm=()=>{setOpen(false);setEditing(null);setForm({name:'',classIds:[]});setError('');};
  const submit=async e=>{
    e.preventDefault();
    if(!form.classIds.length){setError('Select at least one class');return;}
    const payload={name:form.name.trim(),classIds:form.classIds.map(Number)};
    try{
      if(editing) await api.put(`/subjects/${editing}`,payload);
      else await api.post('/subjects',payload);
      closeForm();setSearch('');setSubjectFilter('');setClassFilter('');
      await load();
    }catch(e){setError(appError(e));}
  };
  const toggleClass=id=>setForm(f=>({...f,classIds:f.classIds.includes(id)?f.classIds.filter(classId=>classId!==id):[...f.classIds,id]}));
  const edit=row=>{setError('');setEditing(row.id);setForm({name:row.name,classIds:(row.classIds||[]).map(Number)});setOpen(true);};
  const deleteSubject=async row=>{
    if(!window.confirm(`Delete subject "${row.name}"? Existing assessments and marks will remain available.`)) return;
    try{await api.delete(`/subjects/${row.id}`);await load();}
    catch(e){setError(appError(e));}
  };
  const filteredRows=rows.filter(row=>
    (!subjectFilter||String(row.id)===subjectFilter)&&
    (!classFilter||(row.classIds||[]).map(Number).includes(Number(classFilter)))&&
    `${row.name} ${row.classNames||''}`.toLowerCase().includes(search.trim().toLowerCase())
  );
  const openNew=()=>{setError('');setEditing(null);setForm({name:'',classIds:[]});setOpen(true);};
  const assignments=rows.reduce((total,row)=>total+(row.classIds||[]).length,0);
  const classesCovered=new Set(rows.flatMap(row=>(row.classIds||[]).map(Number))).size;
  const summaries=[
    {label:'Active subjects',value:rows.length,Icon:BookOpen,color:'blue'},
    {label:'Class assignments',value:assignments,Icon:ClipboardList,color:'green'},
    {label:'Classes covered',value:classesCovered,Icon:School,color:'purple'}
  ];
  const subjectRows=filteredRows.map(row=>{
    const assignedClasses=classes.filter(classItem=>(row.classIds||[]).map(Number).includes(Number(classItem.id)));
    return [
      <div className="subject-name-cell" key={`name-${row.id}`}><span><BookOpen size={16}/></span><div><strong>{row.name}</strong><small>{row.code||'Academic subject'}</small></div></div>,
      <span className="subject-assignment-count" key={`count-${row.id}`}>{(row.classIds||[]).length} {(row.classIds||[]).length===1?'class':'classes'}</span>,
      <div className="subject-class-tags" key={`classes-${row.id}`}>{assignedClasses.length?assignedClasses.map(classItem=><span key={classItem.id}>{classItem.name}{classItem.section?` - ${classItem.section}`:''}</span>):<span className="subject-unassigned">No classes assigned</span>}</div>,
      <div className="action-buttons subject-actions" key={`actions-${row.id}`}>
        <button className="table-action icon-only" title="Edit" aria-label={`Edit ${row.name}`} onClick={()=>edit(row)}><Pencil size={14}/></button>
        <button className="table-action danger icon-only" title="Delete" aria-label={`Delete ${row.name}`} onClick={()=>deleteSubject(row)}><Trash2 size={14}/></button>
      </div>
    ];
  });
  return <>
    <PageHeader title="Subject Management" subtitle="Organize subjects and their class assignments" action="Add Subject" onAction={openNew}/>
    {error&&!open&&<div className="alert error" role="alert">{error}</div>}
    <div className="stat-grid subject-summary">{summaries.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    <form className="subject-toolbar" onSubmit={e=>e.preventDefault()}>
      <label className="subject-search"><Search size={16}/><input aria-label="Search subjects" type="search" placeholder="Search subject or class" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label><span>Subject</span><select aria-label="Filter by subject" value={subjectFilter} onChange={e=>setSubjectFilter(e.target.value)}><option value="">All subjects</option>{rows.map(row=><option key={row.id} value={row.id}>{row.name} — {row.classNames||'No classes'}</option>)}</select></label>
      <label><span>Class</span><select aria-label="Filter by class" value={classFilter} onChange={e=>setClassFilter(e.target.value)}><option value="">All classes</option>{classes.map(classItem=><option key={classItem.id} value={classItem.id}>{classItem.name}{classItem.section?` - ${classItem.section}`:''}</option>)}</select></label>
      {(search||subjectFilter||classFilter)&&<button className="secondary" type="button" onClick={()=>{setSearch('');setSubjectFilter('');setClassFilter('');}}>Reset</button>}
    </form>
    {open&&<FormModal title={editing?'Edit Subject':'Add Subject'} onClose={closeForm} onSubmit={submit}>
      {error&&<div className="full-field alert error" role="alert">{error}</div>}
      <label className="full-field">Subject name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required maxLength={100} placeholder="e.g. Mathematics"/></label>
      <div className="full-field"><div className="subject-class-label">Assign to classes</div><p className="subject-form-hint">Select every class that teaches this subject.</p><div className="check-grid">{classes.map(classItem=><label key={classItem.id}><input type="checkbox" checked={form.classIds.includes(Number(classItem.id))} onChange={()=>toggleClass(Number(classItem.id))}/>{classItem.name}{classItem.section?` - ${classItem.section}`:''}</label>)}</div></div>
    </FormModal>}
    <section className="panel subject-directory">
      <div className="subject-directory-head"><div><span>Academic structure</span><h3>Subjects and classes</h3></div><span>{filteredRows.length} of {rows.length} subjects</span></div>
      {loading?<div className="subject-empty">Loading subjects...</div>:!rows.length?<div className="subject-empty">No active subjects yet. Add a subject and assign it to one or more classes.</div>:!filteredRows.length?<div className="subject-empty">No subjects match the selected search and filters.</div>:<Table headers={['Subject','Assignments','Classes','Actions']} rows={subjectRows}/>}
    </section>
  </>;
}

function Assessments({teacherView=false}){
  const [rows,setRows]=useState([]);
  const [classes,setClasses]=useState([]);
  const [subjects,setSubjects]=useState([]);
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState('');
  const [classFilter,setClassFilter]=useState('');
  const [subjectFilter,setSubjectFilter]=useState('');
  const [form,setForm]=useState({name:'',class_id:'',subject_id:'',total_marks:'',examination_date:'',status:'draft'});
  const load=useCallback(async()=>{
    setLoading(true);
    try{const {data}=await api.get('/assessments');setRows(data);setError('');}
    catch(e){setRows([]);setError(appError(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{
    load();
    const loadOptions=async()=>{
      try{
        if(teacherView){
          const {data}=await api.get('/teacher/assignments');
          setClasses(data.classes);setSubjects(data.subjects);
        }else{
          const [classResponse,subjectResponse]=await Promise.all([api.get('/classes'),api.get('/subjects')]);
          setClasses(classResponse.data);setSubjects(subjectResponse.data);
        }
      }catch(e){setError(appError(e));}
    };
    loadOptions();
  },[load,teacherView]);
  const closeForm=()=>{setOpen(false);setEditing(null);setError('');setForm({name:'',class_id:'',subject_id:'',total_marks:'',examination_date:'',status:'draft'});};
  const submit=async e=>{
    e.preventDefault();
    try{
      const payload={...form,name:form.name.trim(),class_id:Number(form.class_id),subject_id:Number(form.subject_id),total_marks:Number(form.total_marks)};
      if(editing) await api.put(`/assessments/${editing}`,payload);
      else await api.post('/assessments',payload);
      closeForm();setSearch('');setClassFilter('');setSubjectFilter('');
      await load();
    }catch(e){setError(appError(e));}
  };
  const availableSubjects=subjects.filter(subject=>!form.class_id||!subject.classIds?.length||subject.classIds.map(Number).includes(Number(form.class_id)));
  const openForm=()=>{setEditing(null);setError('');setForm({name:'',class_id:'',subject_id:'',total_marks:'',examination_date:'',status:'draft'});setOpen(true);};
  const editTest=row=>{
    setEditing(row.id);setError('');
    setForm({name:row.name||'',class_id:String(row.class_id||''),subject_id:String(row.subject_id||''),total_marks:String(row.total_marks||''),examination_date:row.examination_date?String(row.examination_date).slice(0,10):'',status:row.status==='published'?'published':'draft'});
    setOpen(true);
  };
  const deleteTest=async row=>{
    if(!window.confirm(`Permanently delete test "${row.name}" and all of its saved marks? This cannot be undone.`))return;
    try{await api.delete(`/assessments/${row.id}`);await load();setError('');}
    catch(e){setError(appError(e));}
  };
  const filteredRows=rows.filter(row=>{
    const query=search.trim().toLowerCase();
    const matchesSearch=!query||`${row.name} ${row.class_name||''} ${row.subject_name||''}`.toLowerCase().includes(query);
    return matchesSearch&&(!classFilter||String(row.class_id)===classFilter)&&(!subjectFilter||String(row.subject_id)===subjectFilter);
  });
  const summary=[
    {label:teacherView?'My tests':'Total tests',value:rows.length,Icon:ClipboardList,color:'blue'}
  ];
  const testRows=filteredRows.map(row=>[
    <div className="test-name-cell" key={`name-${row.id}`}><strong>{row.name}</strong><small>Test #{row.id}</small></div>,
    <span className="test-class-tag" key={`class-${row.id}`}>{row.class_name||'—'}</span>,
    <span className="test-subject" key={`subject-${row.id}`}>{row.subject_name||'—'}</span>,
    <strong className="test-total-marks" key={`marks-${row.id}`}>{Number(row.total_marks).toLocaleString()} marks</strong>,
    <span className="test-date" key={`date-${row.id}`}>{row.examination_date?String(row.examination_date).slice(0,10):'Not scheduled'}</span>,
    <div className="action-buttons test-actions" key={`actions-${row.id}`}>
      <button className="table-action icon-only" title="Edit" aria-label={`Edit ${row.name}`} onClick={()=>editTest(row)}><Pencil size={14}/></button>
      <button className="table-action danger icon-only" title="Delete" aria-label={`Delete ${row.name}`} onClick={()=>deleteTest(row)}><Trash2 size={14}/></button>
    </div>
  ]);
  const title=teacherView?'My Tests':'Test Management';
  return <>
    <PageHeader title={title} subtitle={teacherView?'Create tests for your assigned classes and subjects':'Create tests and manage class marks'} action="Create Test" onAction={openForm}/>
    {error&&!open&&<div className="alert error" role="alert">{error}</div>}
    <div className="stat-grid test-summary">{summary.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    <div className="test-toolbar">
      <label className="test-search"><Search size={16}/><input aria-label="Search tests" type="search" placeholder="Search test, class, or subject" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label><span>Class</span><select aria-label="Filter tests by class" value={classFilter} onChange={e=>setClassFilter(e.target.value)}><option value="">All classes</option>{classes.map(classItem=><option key={classItem.id} value={classItem.id}>{classItem.name}{classItem.section?` - ${classItem.section}`:''}</option>)}</select></label>
      <label><span>Subject</span><select aria-label="Filter tests by subject" value={subjectFilter} onChange={e=>setSubjectFilter(e.target.value)}><option value="">All subjects</option>{subjects.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
      {(search||classFilter||subjectFilter)&&<button className="secondary" onClick={()=>{setSearch('');setClassFilter('');setSubjectFilter('');}}>Reset</button>}
    </div>
    {open&&<FormModal title={editing?'Edit Test':'Create Test'} onClose={closeForm} onSubmit={submit}>
      {error&&<div className="full-field alert error" role="alert">{error}</div>}
      <label className="full-field">Test name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required maxLength={150} placeholder="e.g. Midterm Examination"/></label>
      <label>Class<select value={form.class_id} onChange={e=>setForm({...form,class_id:e.target.value,subject_id:''})} required><option value="">Select class</option>{classes.map(classItem=><option key={classItem.id} value={classItem.id}>{classItem.name}{classItem.section?` - ${classItem.section}`:''}</option>)}</select></label>
      <label>Subject<select value={form.subject_id} onChange={e=>setForm({...form,subject_id:e.target.value})} required><option value="">Select subject</option>{availableSubjects.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>
      <label>Total marks<input type="number" min="1" step="0.01" value={form.total_marks} onChange={e=>setForm({...form,total_marks:e.target.value})} required/></label>
      <label>Examination date<input type="date" value={form.examination_date} onChange={e=>setForm({...form,examination_date:e.target.value})}/></label>
    </FormModal>}
    <section className="panel test-directory">
      <div className="test-directory-head"><div><span>Assessment records</span><h3>{teacherView?'My tests':'Tests and assessments'}</h3></div><span>{filteredRows.length} of {rows.length} tests{loading?' · Updating':''}</span></div>
      {loading&&!rows.length?<div className="test-empty">Loading tests...</div>:error&&!rows.length?<div className="test-empty">Test records could not be loaded.</div>:!rows.length?<div className="test-empty">No tests have been created yet. Create a test to begin recording class marks.</div>:!filteredRows.length?<div className="test-empty">No tests match the selected search and filters.</div>:<Table headers={['Test','Class','Subject','Total marks','Date','Actions']} rows={testRows}/>}
    </section>
  </>;
}

function Teachers(){
  const [rows,setRows]=useState([]);
  const [classes,setClasses]=useState([]);
  const [subjects,setSubjects]=useState([]);
  const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const [search,setSearch]=useState('');
  const [statusFilter,setStatusFilter]=useState('');
  const [form,setForm]=useState({name:'',father_name:'',phone:'',email:'',address:'',username:'',password:'',classIds:[],subjectIds:[],active:true});
  const load=useCallback(async()=>{
    setLoading(true);
    try{const {data}=await api.get('/teachers');setRows(data);setError('');}
    catch(e){setRows([]);setError(appError(e));}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{
    load();
    Promise.all([api.get('/classes'),api.get('/subjects')]).then(([classResponse,subjectResponse])=>{
      setClasses(classResponse.data);setSubjects(subjectResponse.data);
    }).catch(e=>setError(appError(e)));
  },[load]);
  const submit=async e=>{
    e.preventDefault();
    try{
      const payload={...form,name:form.name.trim(),father_name:form.father_name.trim(),phone:form.phone.trim(),email:form.email.trim(),username:form.username.trim(),address:form.address.trim(),classIds:form.classIds.map(Number),subjectIds:form.subjectIds.map(Number)};
      if(editing) await api.put(`/teachers/${editing}`,payload);
      else await api.post('/teachers',payload);
      setOpen(false);setEditing(null);setError('');
      setForm({name:'',father_name:'',phone:'',email:'',address:'',username:'',password:'',classIds:[],subjectIds:[],active:true});
      setSearch('');setStatusFilter('');
      await load();
    }catch(e){setError(appError(e));}
  };
  const edit=teacher=>{
    setEditing(teacher.id);
    setError('');
    setForm({name:teacher.name||'',father_name:teacher.father_name||'',phone:teacher.phone||'',email:teacher.email||'',address:teacher.address||'',username:teacher.username||'',password:'',classIds:(teacher.classIds||[]).map(Number),subjectIds:(teacher.subjectIds||[]).map(Number),active:!!teacher.active});
    setOpen(true);
  };
  const removeTeacher=async teacher=>{
    if(!window.confirm(`Delete "${teacher.name}" account? They will lose access, but their assigned records will remain.`)) return;
    try{await api.delete(`/teachers/${teacher.id}`);await load();}
    catch(e){setError(appError(e));}
  };
  const createTeacher=()=>{
    setEditing(null);setError('');
    setForm({name:'',father_name:'',phone:'',email:'',address:'',username:'',password:'',classIds:[],subjectIds:[],active:true});
    setOpen(true);
  };
  const toggle=(key,id)=>setForm(f=>({...f,[key]:f[key].includes(id)?f[key].filter(x=>x!==id):[...f[key],id]}));
  const filteredRows=rows.filter(teacher=>{
    const query=search.trim().toLowerCase();
    const matchesSearch=!query||`${teacher.name||''} ${teacher.username||''} ${teacher.email||''} ${teacher.phone||''}`.toLowerCase().includes(query);
    return matchesSearch&&(statusFilter===''||(statusFilter==='active'&&teacher.active)||(statusFilter==='inactive'&&!teacher.active));
  });
  const summaries=[
    {label:'Teacher accounts',value:rows.length,Icon:Users,color:'blue'},
    {label:'Active accounts',value:rows.filter(teacher=>teacher.active).length,Icon:GraduationCap,color:'green'},
    {label:'Class assignments',value:rows.reduce((total,teacher)=>total+(teacher.classIds||[]).length,0),Icon:School,color:'purple'},
    {label:'Subject assignments',value:rows.reduce((total,teacher)=>total+(teacher.subjectIds||[]).length,0),Icon:BookOpen,color:'orange'}
  ];
  const teacherRows=filteredRows.map(teacher=>{
    const assignedClasses=(teacher.classIds||[]).map(id=>classes.find(classItem=>Number(classItem.id)===Number(id))?.name).filter(Boolean);
    const assignedSubjects=(teacher.subjectIds||[]).map(id=>subjects.find(subject=>Number(subject.id)===Number(id))).filter(Boolean).map(subject=>subject.classNames?`${subject.name} - ${subject.classNames}`:subject.name);
    const assignmentTags=(items,label)=>items.length?<div className="teacher-assignment-tags">{items.slice(0,2).map(item=><span key={`${label}-${teacher.id}-${item}`}>{item}</span>)}{items.length>2&&<span className="teacher-more-tag">+{items.length-2}</span>}</div>:<span className="teacher-unassigned">No {label.toLowerCase()} assigned</span>;
    return [
      <div className="teacher-name-cell" key={`name-${teacher.id}`}><span>{teacher.name?.charAt(0)?.toUpperCase()||'T'}</span><div><strong>{teacher.name}</strong><small>{teacher.username||'No username'}</small></div></div>,
      <div className="teacher-contact-cell" key={`contact-${teacher.id}`}><strong>{teacher.email||'—'}</strong><small>{teacher.phone||'No phone provided'}</small></div>,
      <div className="teacher-assignment-cell" key={`assignments-${teacher.id}`}><div><small>Classes</small>{assignmentTags(assignedClasses,'classes')}</div><div><small>Subjects</small>{assignmentTags(assignedSubjects,'subjects')}</div></div>,
      <span className={`teacher-status ${teacher.active?'active':'inactive'}`} key={`status-${teacher.id}`}>{teacher.active?'Active':'Inactive'}</span>,
      <div className="action-buttons teacher-actions" key={`actions-${teacher.id}`}>
        <button className="table-action icon-only" title="Edit" aria-label={`Edit ${teacher.name}`} onClick={()=>edit(teacher)}><Pencil size={14}/></button>
        {teacher.active&&<button className="table-action danger icon-only" title="Delete" aria-label={`Delete ${teacher.name}`} onClick={()=>removeTeacher(teacher)}><Trash2 size={14}/></button>}
      </div>
    ];
  });
  return <>
    <PageHeader title="Teacher Management" subtitle="Manage teacher accounts, access, and class/subject assignments" action="Create Account" onAction={createTeacher}/>
    {error&&!open&&<div className="alert error" role="alert">{error}</div>}
    <div className="stat-grid teacher-summary">{summaries.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>{value}</strong></div></div>)}</div>
    <div className="teacher-toolbar">
      <label className="teacher-search"><Search size={16}/><input aria-label="Search teachers" type="search" placeholder="Search name, username, email, or phone" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <label><span>Account status</span><select aria-label="Filter teachers by status" value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}><option value="">All accounts</option><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      {(search||statusFilter)&&<button className="secondary" onClick={()=>{setSearch('');setStatusFilter('');}}>Reset</button>}
    </div>
    {open&&<FormModal title={editing?'Edit Teacher Account':'Create Teacher Account'} onClose={()=>{setOpen(false);setEditing(null);setError('');}} onSubmit={submit}>
      {error&&<div className="full-field alert error" role="alert">{error}</div>}
      <label>Name<input value={form.name} onChange={e=>setForm({...form,name:e.target.value})} required maxLength={150}/></label>
      <label>Father name<input value={form.father_name} onChange={e=>setForm({...form,father_name:e.target.value})}/></label>
      <label>Phone<input type="tel" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
      <label>Email<input type="email" value={form.email} onChange={e=>setForm({...form,email:e.target.value})} required/></label>
      <label>Username<input value={form.username} onChange={e=>setForm({...form,username:e.target.value})} required={!editing} disabled={!!editing}/></label>
      <PasswordInput label={editing?'New password (optional)':'Password'} value={form.password} onChange={e=>setForm({...form,password:e.target.value})} placeholder={editing?'Leave blank to keep current password':'At least 12 characters'} required={!editing} minLength={12} maxLength={72}/>
      <label className="full-field">Address<input value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>
      <label className="full-field">Account status<select value={form.active?'active':'inactive'} onChange={e=>setForm({...form,active:e.target.value==='active'})}><option value="active">Active</option><option value="inactive">Inactive</option></select></label>
      <div className="full-field teacher-assignment-picker"><strong>Assigned subjects</strong><p>Select the subjects this teacher can manage. Each subject shows the classes it is taught in.</p><div className="check-grid">{subjects.map(subject=><label key={subject.id}><input type="checkbox" checked={form.subjectIds.includes(Number(subject.id))} onChange={()=>toggle('subjectIds',Number(subject.id))}/>{subject.name}{subject.classNames?` - ${subject.classNames}`:''}</label>)}</div></div>
    </FormModal>}
    <section className="panel teacher-directory">
      <div className="teacher-directory-head"><div><span>Staff directory</span><h3>Teacher accounts</h3></div><span>{filteredRows.length} of {rows.length} teachers{loading?' · Updating':''}</span></div>
      {loading&&!rows.length?<div className="teacher-empty">Loading teacher accounts...</div>:error&&!rows.length?<div className="teacher-empty">Teacher accounts could not be loaded.</div>:!rows.length?<div className="teacher-empty">No teacher accounts found. Create an account to assign classes and subjects.</div>:!filteredRows.length?<div className="teacher-empty">No teachers match the current search or status filter.</div>:<Table headers={['Teacher','Contact','Assignments','Status','Actions']} rows={teacherRows}/>}
    </section>
  </>;
}

function Fees(){
  const [rows,setRows]=useState([]);
  const [selected,setSelected]=useState(null);
  const [amount,setAmount]=useState('');
  const [search,setSearch]=useState('');
  const [filter,setFilter]=useState('all');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [date,setDate]=useState(localDateString());
  const load=useCallback(async()=>{
    try{
      const {data}=await api.get('/fees',{params:{month:localDateString().slice(0,7)}});
      setRows(data);
      setError('');
    }catch(e){setError(appError(e));}
  },[]);
  useEffect(()=>{load();},[load]);
  const pay=async e=>{
    e.preventDefault();
    try{
      await api.post('/fees/payments',{student_id:selected.id,amount:Number(amount),payment_date:date,month:date.slice(0,7),payment_method:'Cash'});
      setSelected(null);setAmount('');setError('');setNotice('Payment recorded successfully');await load();
    }catch(e){setError(appError(e));}
  };
  const today=localDateString();
  const totals={
    monthly:rows.reduce((sum,row)=>sum+Number(row.monthly_fee||0),0),
    collected:rows.reduce((sum,row)=>sum+Number(row.paid||0),0),
    pending:rows.reduce((sum,row)=>sum+Number(row.pending||0),0)
  };
  const filteredRows=rows.filter(row=>{
    const query=search.trim().toLowerCase();
    const matchesSearch=!query||`${row.roll_number} ${row.name} ${row.class_name||''}`.toLowerCase().includes(query);
    const dueDate=row.next_due_date?String(row.next_due_date).slice(0,10):'';
    const status=Number(row.pending)<=0?'paid':dueDate&&dueDate<today?'overdue':'pending';
    return matchesSearch&&(filter==='all'||filter===status);
  });
  const summary=[
    {label:'Monthly Fees',value:totals.monthly,Icon:WalletCards,color:'blue'},
    {label:'Collected This Month',value:totals.collected,Icon:CircleDollarSign,color:'green'},
    {label:'Outstanding Balance',value:totals.pending,Icon:TrendingDown,color:'orange'}
  ];
  return <>
    <PageHeader title="Fee Management" subtitle="Monitor collections, outstanding balances, and due dates"/>
    {error&&!selected&&<div className="alert error">{error}</div>}
    {notice&&<div className="alert success">{notice}</div>}
    <div className="stat-grid fee-summary">{summary.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>PKR {value.toLocaleString()}</strong></div></div>)}</div>
    <div className="toolbar fee-toolbar">
      <label className="search-box"><Search size={16}/><input type="search" aria-label="Search fees" placeholder="Search student, roll, or class" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <select aria-label="Filter fees" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All students</option><option value="pending">Outstanding</option><option value="overdue">Overdue</option><option value="paid">Paid</option></select>
    </div>
    {selected&&<FormModal title={`Record Payment — ${selected.name}`} onClose={()=>{setSelected(null);setError('');}} onSubmit={pay}>{error&&<div className="full-field alert error">{error}</div>}<div className="full-field fee-payment-context">Outstanding balance: <strong>PKR {Number(selected.pending).toLocaleString()}</strong></div><label>Amount<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} max={selected.pending} required/></label><label>Payment Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} required/></label></FormModal>}
    <section className="panel"><Table headers={['Student','Class','Monthly Fee','Paid This Month','Balance','Next Due','Status','Actions']} rows={filteredRows.map(r=>{
      const pending=Number(r.pending);
      const dueDate=r.next_due_date?String(r.next_due_date).slice(0,10):'';
      const status=pending<=0?{label:'Paid',kind:'paid'}:dueDate&&dueDate<today?{label:'Overdue',kind:'overdue'}:dueDate===today?{label:'Due Today',kind:'due'}:{label:'Pending',kind:'pending'};
      const phone=normalizeWhatsAppNumber(r.guardian_phone);
      const message=`Assalam-o-Alaikum ${r.guardian_name||'Guardian'}, ${r.name} has an outstanding fee balance of PKR ${pending.toLocaleString()}. Please contact LMS Rising Star Academy for details.`;
      const reminder=pending>0?(phone?<a className="whatsapp-reminder" href={`https://wa.me/${phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer" aria-label={`WhatsApp fee reminder for ${r.name}`}><MessageCircle size={14}/>WhatsApp</a>:<span className="no-guardian-phone">No phone</span>):'—';
      const dueLabel=dueDate?new Date(`${dueDate}T00:00:00`).toLocaleDateString():'—';
      return [<div className="fee-student-cell" key={r.id}><strong>{r.name}</strong><span>Roll {r.roll_number}</span></div>,r.class_name||'—',`PKR ${Number(r.monthly_fee).toLocaleString()}`,`PKR ${Number(r.paid).toLocaleString()}`,<strong className={pending>0?'fee-balance-pending':'fee-balance-paid'} key={`balance-${r.id}`}>PKR ${pending.toLocaleString()}</strong>,dueLabel,<span className={`fee-status ${status.kind}`} key={`status-${r.id}`}>{status.label}</span>,<div className="action-buttons"><button className="table-action" disabled={pending<=0} onClick={()=>{setError('');setAmount('');setSelected(r);}}>Pay</button>{reminder}</div>];
    })}/></section>
  </>;
}

function FinancialManagement(){
  const [rows,setRows]=useState([]);
  const [filter,setFilter]=useState('all');
  const [open,setOpen]=useState(false);
  const [error,setError]=useState('');
  const [form,setForm]=useState({type:'expense',title:'',category:'',source:'',amount:'',date:localDateString(),payment_method:'Cash',description:''});
  const load=useCallback(async()=>{
    try{
      const [expenseResponse,incomeResponse]=await Promise.all([api.get('/expenses'),api.get('/income')]);
      const expenses=expenseResponse.data.map(row=>({...row,kind:'expense',type:'Expense',detail:row.category||'—',date:row.expense_date,method:row.payment_method||'—'}));
      const income=incomeResponse.data.map(row=>({...row,kind:'income',type:'Income',detail:row.source||'—',date:row.income_date,method:'—'}));
      setRows([...expenses,...income].sort((a,b)=>new Date(b.date)-new Date(a.date)));
      setError('');
    }catch(e){setError(appError(e));}
  },[]);
  useEffect(()=>{load();},[load]);
  const totalIncome=rows.filter(row=>row.kind==='income').reduce((total,row)=>total+Number(row.amount),0);
  const totalExpenses=rows.filter(row=>row.kind==='expense').reduce((total,row)=>total+Number(row.amount),0);
  const visibleRows=filter==='all'?rows:rows.filter(row=>row.kind===filter);
  const resetForm=()=>setForm({type:'expense',title:'',category:'',source:'',amount:'',date:localDateString(),payment_method:'Cash',description:''});
  const submit=async e=>{
    e.preventDefault();
    try{
      const amount=Number(form.amount);
      if(form.type==='expense'){
        await api.post('/expenses',{title:form.title,category:form.category,amount,expense_date:form.date,payment_method:form.payment_method,description:form.description});
      }else{
        await api.post('/income',{title:form.title,source:form.source,amount,income_date:form.date,description:form.description});
      }
      setOpen(false);
      resetForm();
      await load();
    }catch(e){setError(appError(e));}
  };
  const summaries=[
    {label:'Total Income',value:totalIncome,Icon:TrendingUp,color:'green'},
    {label:'Total Expenses',value:totalExpenses,Icon:TrendingDown,color:'red'},
    {label:'Net Balance',value:totalIncome-totalExpenses,Icon:CircleDollarSign,color:'blue'}
  ];
  return <>
    <PageHeader title="Financial Management" subtitle="Track income and expenses in one place" action="Add Transaction" onAction={()=>{setError('');resetForm();setOpen(true);}}/>
    {error&&<div className="alert error">{error}</div>}
    <div className="stat-grid finance-summary">{summaries.map(({label,value,Icon,color})=><div className="stat-card" key={label}><div className={`stat-icon ${color}`}><Icon size={21}/></div><div><span>{label}</span><strong>PKR {value.toLocaleString()}</strong></div></div>)}</div>
    <div className="toolbar finance-toolbar"><strong>Transactions</strong><select aria-label="Filter transactions" value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">All transactions</option><option value="income">Income</option><option value="expense">Expenses</option></select></div>
    {open&&<FormModal title="Add Financial Transaction" onClose={()=>setOpen(false)} onSubmit={submit}>
      <label>Transaction Type<select value={form.type} onChange={e=>setForm({...form,type:e.target.value})}><option value="expense">Expense</option><option value="income">Income</option></select></label>
      <label>Title<input value={form.title} onChange={e=>setForm({...form,title:e.target.value})} required/></label>
      {form.type==='expense'
        ? <label>Category<select value={form.category} onChange={e=>setForm({...form,category:e.target.value})}><option value="">Select</option><option>Electricity</option><option>Rent</option><option>Salaries</option><option>Internet</option><option>Stationery</option><option>Maintenance</option><option>Other</option></select></label>
        : <label>Source<input value={form.source} onChange={e=>setForm({...form,source:e.target.value})}/></label>}
      <label>Amount<input type="number" min="0.01" step="0.01" value={form.amount} onChange={e=>setForm({...form,amount:e.target.value})} required/></label>
      <label>Date<input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})} required/></label>
      {form.type==='expense'&&<label>Payment Method<select value={form.payment_method} onChange={e=>setForm({...form,payment_method:e.target.value})}><option>Cash</option><option>Bank</option><option>Mobile Wallet</option></select></label>}
      <label className="full-field">Description<input value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label>
    </FormModal>}
    <section className="panel"><Table headers={['Type','Title','Category / Source','Amount','Date','Method']} rows={visibleRows.map(row=>[<span className={`finance-type ${row.kind}`} key={row.id}>{row.type}</span>,row.title,row.detail,`PKR ${Number(row.amount).toLocaleString()}`,new Date(`${String(row.date).slice(0,10)}T00:00:00`).toLocaleDateString(),row.method])}/></section>
  </>;
}

function FinancialReports(){
  const [reportType,setReportType]=useState('class-attendance');
  const [classes,setClasses]=useState([]);
  const [students,setStudents]=useState([]);
  const [subjects,setSubjects]=useState([]);
  const [assessments,setAssessments]=useState([]);
  const [classId,setClassId]=useState('');
  const [studentId,setStudentId]=useState('');
  const [testSubjectId,setTestSubjectId]=useState('');
  const [selectedSubjectIds,setSelectedSubjectIds]=useState([]);
  const [studentSearch,setStudentSearch]=useState('');
  const [studentPickerOpen,setStudentPickerOpen]=useState(false);
  const [assessmentId,setAssessmentId]=useState('');
  const [error,setError]=useState('');
  const [loadingOptions,setLoadingOptions]=useState(true);
  const [generating,setGenerating]=useState(false);
  useEffect(()=>{
    Promise.all([api.get('/classes'),api.get('/students',{params:{status:'active'}}),api.get('/assessments'),api.get('/subjects')])
      .then(([classResponse,studentResponse,assessmentResponse,subjectResponse])=>{
        setClasses(classResponse.data);
        setStudents(studentResponse.data);
        setAssessments(assessmentResponse.data);
        setSubjects(subjectResponse.data);
      })
      .catch(e=>setError(appError(e)))
      .finally(()=>setLoadingOptions(false));
  },[]);
  const availableAssessments=assessments.filter(a=>a.status==='published');
  const classAssessments=availableAssessments.filter(a=>String(a.class_id)===classId);
  const filteredClassAssessments=classAssessments.filter(a=>!testSubjectId||String(a.subject_id)===testSubjectId);
  const filteredStudentAssessments=availableAssessments.filter(a=>!testSubjectId||String(a.subject_id)===testSubjectId);
  const classTestSubjectOptions=subjects.filter(subject=>(subject.classIds||[]).map(Number).includes(Number(classId)));
  const studentTestSubjectIds=new Set(availableAssessments.map(assessment=>Number(assessment.subject_id)));
  const studentTestSubjectOptions=subjects.filter(subject=>studentTestSubjectIds.has(Number(subject.id)));
  const filteredStudents=students.filter(student=>`${student.roll_number} ${student.name}`.toLowerCase().includes(studentSearch.trim().toLowerCase()));
  const selectedStudent=students.find(student=>String(student.id)===String(studentId));
  const classReport=reportType==='class-attendance'||reportType==='class-test';
  const studentReport=reportType==='student-attendance'||reportType==='student-test';
  const dateReport=reportType==='class-attendance'||reportType==='student-attendance';
  const subjectClassId=reportType==='class-attendance'?classId:reportType==='student-attendance'?selectedStudent?.class_id:'';
  const selectedStudentSubjects=Array.isArray(selectedStudent?.subject_ids)?selectedStudent.subject_ids.map(Number):[];
  const availableSubjects=subjects.filter(subject=>
    (subject.classIds||[]).map(Number).includes(Number(subjectClassId))&&
    (!selectedStudentSubjects.length||selectedStudentSubjects.includes(Number(subject.id)))
  );
  const subjectOptionKey=availableSubjects.map(subject=>subject.id).join(',');
  useEffect(()=>{
    setSelectedSubjectIds(subjectOptionKey?subjectOptionKey.split(','):[]);
  },[subjectOptionKey]);
  const downloadReport=async event=>{
    event.preventDefault();
    if(studentReport&&!studentId){
      setError('Choose a student from the search results');
      setStudentPickerOpen(true);
      return;
    }
    if(dateReport&&!selectedSubjectIds.length){
      setError('Select at least one subject');
      return;
    }
    setError('');
    setGenerating(true);
    try{
      const params={type:reportType};
      if(reportType==='class-attendance'){
        Object.assign(params,{classId,subjectIds:selectedSubjectIds.join(',')});
      }else if(reportType==='student-attendance'){
        Object.assign(params,{studentId,subjectIds:selectedSubjectIds.join(',')});
      }else if(reportType==='class-test'){
        Object.assign(params,{classId});
        if(assessmentId)params.assessmentId=assessmentId;
        if(testSubjectId)params.subjectId=testSubjectId;
      }else{
        Object.assign(params,{studentId});
        if(assessmentId) params.assessmentId=assessmentId;
        if(testSubjectId)params.subjectId=testSubjectId;
      }
      const response=await api.get('/reports/pdf',{params,responseType:'blob'});
      const url=window.URL.createObjectURL(response.data);
      const anchor=document.createElement('a');
      const disposition=response.headers['content-disposition'];
      anchor.href=url;
      anchor.download=disposition?.match(/filename="?([^";]+)"?/i)?.[1]||`${reportType}-report.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>window.URL.revokeObjectURL(url),1000);
    }catch(e){
      const responseData=e.response?.data;
      if(responseData instanceof Blob){
        const text=await responseData.text();
        try{setError(JSON.parse(text).message||appError(e));}
        catch{setError(text||appError(e));}
      }else setError(appError(e));
    }finally{setGenerating(false);}
  };
  return <>
    <PageHeader title="Report" subtitle="Generate and download attendance and test reports"/>
    {error&&<div className="alert error">{error}</div>}
    <section className="panel report-builder">
      <div className="report-builder-heading"><FileBarChart size={22}/><div><strong>PDF Report</strong><span>Choose the report, apply filters, and download it.</span></div></div>
      <form className="form-grid report-filter-grid" onSubmit={downloadReport}>
        <label>Report Type<select value={reportType} onChange={e=>{setReportType(e.target.value);setClassId('');setStudentId('');setTestSubjectId('');setStudentSearch('');setStudentPickerOpen(false);setAssessmentId('');setError('');}}>
          <option value="class-attendance">Class Attendance</option>
          <option value="student-attendance">Student Attendance</option>
          <option value="class-test">Class Test</option>
          <option value="student-test">Student Test</option>
        </select></label>
        {classReport&&<label>Class<select value={classId} onChange={e=>{setClassId(e.target.value);setTestSubjectId('');setAssessmentId('');}} required><option value="">Select class</option>{classes.map(c=><option key={c.id} value={c.id}>{c.name}{c.section?` - ${c.section}`:''}</option>)}</select></label>}
        {studentReport&&<label className="student-report-picker"><span>Search student</span><div className="student-report-search-wrap"><Search size={15}/><input type="search" aria-label="Search student by name or roll number" aria-autocomplete="list" aria-expanded={studentPickerOpen} value={studentPickerOpen?studentSearch:selectedStudent?`${selectedStudent.roll_number} - ${selectedStudent.name}`:studentSearch} onFocus={()=>{setStudentSearch('');setStudentPickerOpen(true);}} onBlur={()=>setStudentPickerOpen(false)} onChange={e=>{setStudentSearch(e.target.value);setStudentId('');setTestSubjectId('');setAssessmentId('');setStudentPickerOpen(true);}} placeholder="Search by student name or roll number" autoComplete="off"/></div>{studentPickerOpen&&<div className="student-report-dropdown" role="listbox">{loadingOptions?<div className="student-report-empty">Loading students...</div>:filteredStudents.length?filteredStudents.map(student=><button type="button" key={student.id} role="option" aria-selected={String(student.id)===String(studentId)} className="student-report-option" onMouseDown={e=>e.preventDefault()} onClick={()=>{setStudentId(String(student.id));setStudentSearch('');setTestSubjectId('');setAssessmentId('');setStudentPickerOpen(false);}}><strong>{student.roll_number} - {student.name}</strong>{student.class_name&&<small>{student.class_name}</small>}</button>):<div className="student-report-empty">No matching students</div>}</div>}</label>}
        {reportType==='class-test'&&<label>Subject<select aria-label="Filter class tests by subject" value={testSubjectId} onChange={e=>{setTestSubjectId(e.target.value);setAssessmentId('');}} disabled={!classId}><option value="">All subjects</option>{classTestSubjectOptions.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>}
        {reportType==='student-test'&&<label>Subject<select aria-label="Filter student tests by subject" value={testSubjectId} onChange={e=>{setTestSubjectId(e.target.value);setAssessmentId('');}}><option value="">All subjects</option>{studentTestSubjectOptions.map(subject=><option key={subject.id} value={subject.id}>{subject.name}</option>)}</select></label>}
        {reportType==='class-test'&&<label>Test<select value={assessmentId} onChange={e=>setAssessmentId(e.target.value)}><option value="">All tests</option>{filteredClassAssessments.map(a=><option key={a.id} value={a.id}>{a.name} - {a.subject_name}</option>)}</select></label>}
        {reportType==='student-test'&&<label>Test (Optional)<select value={assessmentId} onChange={e=>setAssessmentId(e.target.value)}><option value="">All tests</option>{filteredStudentAssessments.map(a=><option key={a.id} value={a.id}>{a.name} - {a.class_name} - {a.subject_name}</option>)}</select></label>}
        {dateReport&&<fieldset className="report-subject-checks">
          <legend>Subjects</legend>
          {!subjectClassId?<p>{reportType==='class-attendance'?'Select a class to see its subjects.':'Select a student to see their subjects.'}</p>:
            !availableSubjects.length?<p>No subjects are assigned for this selection.</p>:
              <div>{availableSubjects.map(subject=><label key={subject.id}><input type="checkbox" checked={selectedSubjectIds.includes(String(subject.id))} onChange={event=>setSelectedSubjectIds(current=>event.target.checked?[...current,String(subject.id)]:current.filter(id=>id!==String(subject.id)))}/>{subject.name}</label>)}</div>}
          <small>Attendance is recorded by class and date; selected subjects are included in the PDF details.</small>
        </fieldset>}
        <div className="report-download-actions"><button className="primary" disabled={generating||loadingOptions||(studentReport&&!studentId)||(dateReport&&!selectedSubjectIds.length)}><Download size={17}/>{generating?'Preparing PDF...':'Download PDF'}</button></div>
      </form>
    </section>
  </>;
}

function TeacherClasses(){
  const [rows,setRows]=useState([]);
  const [subjects,setSubjects]=useState([]);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  useEffect(()=>{api.get('/teacher/assignments').then(r=>{setRows(r.data.classes);setSubjects(r.data.subjects);}).catch(e=>setError(appError(e))).finally(()=>setLoading(false));},[]);
  return <>
    <PageHeader title="My Classes" subtitle="Classes and subjects assigned to you"/>
    {error&&<div className="alert error">{error}</div>}
    {loading?<section className="panel teacher-empty">Loading your classes...</section>:!rows.length?<section className="panel teacher-empty">No classes are assigned to you.</section>:rows.map(row=>{
      const classSubjects=subjects.filter(subject=>(subject.classIds||[]).map(Number).includes(Number(row.id)));
      const subjectRows=classSubjects.length
        ?classSubjects.map(subject=>[subject.name,row.section||'—',row.student_count])
        :[['No subjects assigned',row.section||'—',row.student_count]];
      return <section className="panel teacher-class-panel" key={row.id}>
        <div className="teacher-directory-head"><div><span>Class</span><h3>{row.name}</h3></div><span>{row.student_count} students</span></div>
        <Table headers={['Subject','Section','Students']} rows={subjectRows}/>
      </section>;
    })}
  </>;
}
function TeacherResults({adminView=false}){
  const [assessments,setAssessments]=useState([]);
  const [assessmentId,setAssessmentId]=useState('');
  const [data,setData]=useState(null);
  const [message,setMessage]=useState(null);
  const [search,setSearch]=useState('');
  const [classFilter,setClassFilter]=useState('');
  const [subjectFilter,setSubjectFilter]=useState('');
  const [testsLoading,setTestsLoading]=useState(true);
  const [studentsLoading,setStudentsLoading]=useState(false);
  const [downloading,setDownloading]=useState(false);
  const saveTimers=useRef({});
  useEffect(()=>{
    let active=true;
    api.get('/assessments').then(r=>{if(active)setAssessments(r.data);}).catch(e=>{if(active)setMessage({type:'error',text:appError(e)});}).finally(()=>{if(active)setTestsLoading(false);});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    Object.values(saveTimers.current).forEach(timer=>clearTimeout(timer));
    saveTimers.current={};
    if(!assessmentId){setData(null);setStudentsLoading(false);return;}
    let active=true;
    setData(null);setMessage(null);setSearch('');setStudentsLoading(true);
    api.get(`/results/${assessmentId}`).then(r=>{
      if(active)setData({
        ...r.data,
        students:r.data.students.map(student=>({...student,_savedMarks:student.obtained_marks,_saveStatus:student.obtained_marks===null?'pending':'saved'}))
      });
    }).catch(e=>{if(active)setMessage({type:'error',text:appError(e)});}).finally(()=>{if(active)setStudentsLoading(false);});
    return ()=>{active=false;};
  },[assessmentId]);
  useEffect(()=>()=>Object.values(saveTimers.current).forEach(timer=>clearTimeout(timer)),[]);
  const handleMarksChange=(studentId,value)=>{
    setData(current=>({...current,students:current.students.map(student=>{
      if(student.id!==studentId)return student;
      return {...student,obtained_marks:value,_saveStatus:'saving'};
    })}));
    if(saveTimers.current[studentId])clearTimeout(saveTimers.current[studentId]);
    saveTimers.current[studentId]=setTimeout(async()=>{
      const validMark=value!==''&&Number.isFinite(Number(value))&&Number(value)>=0&&Number(value)<=Number(data.assessment.total_marks);
      if(!validMark){
        setData(current=>({...current,students:current.students.map(student=>student.id===studentId?{...student,_saveStatus:'pending'}:student)}));
        return;
      }
      try{
        await api.post('/results',{assessmentId:Number(assessmentId),results:[{student_id:studentId,obtained_marks:Number(value)}]});
        const studentWasUnmarked=data.students.find(student=>student.id===studentId)?._savedMarks===null;
        setData(current=>({...current,assessment:{...current.assessment,status:'published'},students:current.students.map(student=>student.id===studentId?{...student,_savedMarks:Number(value),_saveStatus:'saved'}:student)}));
        setAssessments(current=>current.map(assessment=>String(assessment.id)===String(assessmentId)?{
          ...assessment,
          status:'published',
          entered_result_count:Number(assessment.entered_result_count)+(studentWasUnmarked?1:0)
        }:assessment));
        setMessage(null);
        const marksComplete=data.students.length>0&&data.students.every(student=>student.id===studentId
          ?isValidMark(value,data.assessment.total_marks)
          :isValidMark(student.obtained_marks,data.assessment.total_marks));
        if(marksComplete)window.dispatchEvent(new Event('teacher-results-updated'));
      }catch(e){
        setData(current=>({...current,students:current.students.map(student=>student.id===studentId?{...student,_saveStatus:'failed'}:student)}));
        setMessage({type:'error',text:appError(e)});
      }finally{
        delete saveTimers.current[studentId];
      }
    },500);
  };
  const downloadSelectedResults=async()=>{
    if(!adminView||!data||downloading)return;
    setMessage(null);
    setDownloading(true);
    try{
      const response=await api.get(`/results/${data.assessment.id}/pdf`,{responseType:'blob'});
      const url=window.URL.createObjectURL(response.data);
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.download=resultPdfFileName(data.assessment);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>window.URL.revokeObjectURL(url),1000);
    }catch(error){
      const responseData=error.response?.data;
      if(responseData instanceof Blob){
        const text=await responseData.text();
        try{setMessage({type:'error',text:JSON.parse(text).message||appError(error)});}
        catch{setMessage({type:'error',text:text||appError(error)});}
      }else setMessage({type:'error',text:appError(error)});
    }finally{setDownloading(false);}
  };
  const isValidMark=(mark,totalMarks)=>mark!==null&&mark!==''&&Number.isFinite(Number(mark))&&Number(mark)>=0&&Number(mark)<=Number(totalMarks);
  const enteredCount=data?.students.filter(student=>isValidMark(student.obtained_marks,data.assessment.total_marks)).length||0;
  const remainingCount=data?data.students.length-enteredCount:0;
  const filteredStudents=data?.students.filter(student=>`${student.roll_number} ${student.name}`.toLowerCase().includes(search.trim().toLowerCase()))||[];
  const uploadableAssessments=adminView?assessments:assessments.filter(item=>Number(item.active_student_count)>Number(item.entered_result_count));
  const classOptions=[...new Map(uploadableAssessments.map(item=>[String(item.class_id),{id:item.class_id,name:item.class_name}])).values()];
  const subjectOptions=[...new Map(uploadableAssessments.map(item=>[String(item.subject_id),{id:item.subject_id,name:item.subject_name}])).values()];
  const filteredAssessments=uploadableAssessments.filter(item=>
    (!classFilter||String(item.class_id)===classFilter)&&
    (!subjectFilter||String(item.subject_id)===subjectFilter)
  );
  const selectedAssessment=assessments.find(item=>String(item.id)===String(assessmentId));
  const selectedResultsComplete=!!selectedAssessment&&Number(selectedAssessment.active_student_count)>0&&Number(selectedAssessment.entered_result_count)>=Number(selectedAssessment.active_student_count);
  return <>
    {adminView?<div className="welcome-row"><div><span>Management</span><h1>Results Entry</h1><p>Enter and save student marks for a selected test</p></div>{data?.students.length>0&&<button type="button" className="primary my-results-header-download" onClick={downloadSelectedResults} disabled={downloading}><Download size={17}/>{downloading?'Preparing PDF...':'Download PDF'}</button>}</div>:<PageHeader title="Upload Results" subtitle="Enter and save student marks for a selected test"/>}
    {message&&<div className={`alert ${message.type}`} role="status">{message.text}</div>}
    <section className="result-selection-panel">
      <label><span>Class</span><select aria-label="Filter results entry by class" value={classFilter} onChange={e=>{setClassFilter(e.target.value);setAssessmentId('');}}><option value="">All classes</option>{classOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>Subject</span><select aria-label="Filter results entry by subject" value={subjectFilter} onChange={e=>{setSubjectFilter(e.target.value);setAssessmentId('');}}><option value="">All subjects</option>{subjectOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>Test</span><select aria-label="Select test" value={assessmentId} onChange={e=>{setAssessmentId(e.target.value);setMessage(null);}}><option value="">Choose a test to enter marks</option>{filteredAssessments.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    </section>
    {studentsLoading&&<div className="result-empty">Loading class roster and saved marks...</div>}
    {data&&<>
      <section className="result-assessment-card">
        <div className="result-assessment-info">
          <span className="result-card-eyebrow">Selected test</span>
          <div className="result-assessment-heading"><h2>{data.assessment.name}</h2></div>
        </div>
        <div className="my-result-meta-details result-entry-meta-details">
          <div><span>Class</span><strong>{data.assessment.class_name}</strong></div>
          <div><span>Subject</span><strong>{data.assessment.subject_name}</strong></div>
          {data.assessment.examination_date&&<div><span>Exam date</span><strong>{String(data.assessment.examination_date).slice(0,10)}</strong></div>}
        </div>
        <div className="result-total"><span>Total marks</span><strong>{Number(data.assessment.total_marks).toLocaleString()}</strong><small>Maximum score</small></div>
      </section>
      <div className="result-entry-summary">
        <div><span>Students</span><strong>{data.students.length}</strong></div>
        <div><span>Valid marks</span><strong>{enteredCount}</strong></div>
        <div><span>Remaining</span><strong>{remainingCount}</strong></div>
      </div>
      <section className="panel result-entry-panel">
        <div className="result-entry-head">
          <div><span>Class roster</span><h3>Enter student marks</h3></div>
          <div className="result-entry-tools">
            <label className="result-search"><Search size={16}/><input aria-label="Search students" type="search" placeholder="Search name or roll" value={search} onChange={e=>setSearch(e.target.value)}/></label>
          </div>
        </div>
        {!data.students.length?<div className="result-empty">No active students are enrolled in this class.</div>:!filteredStudents.length?<div className="result-empty">No students match this search.</div>:<Table headers={['Roll','Student','Obtained marks','Percentage','Entry status']} rows={filteredStudents.map(student=>{
          const valid=isValidMark(student.obtained_marks,data.assessment.total_marks);
          const hasValue=student.obtained_marks!==null&&student.obtained_marks!=='';
          const percentage=valid?`${(100*Number(student.obtained_marks)/Number(data.assessment.total_marks)).toFixed(1)}%`:'—';
          const saveStatus=student._saveStatus||'pending';
          const statusLabel=saveStatus==='saving'?'Saving...':saveStatus==='saved'?'Saved':saveStatus==='failed'?'Failed':valid?'Ready':hasValue?'Invalid':'Required';
          const statusKind=saveStatus==='failed'||(hasValue&&!valid)?'invalid':saveStatus==='saved'||valid?'entered':'pending';
          return [student.roll_number,<div className="result-student-cell" key={`student-${student.id}`}><strong>{student.name}</strong><small>Student</small></div>,<input key={`mark-${student.id}`} className={`mark-input result-mark-input ${hasValue&&!valid?'invalid':''}`} aria-label={`Marks for ${student.name}`} type="text" inputMode="decimal" value={student.obtained_marks??''} disabled={!adminView&&selectedResultsComplete} onChange={e=>handleMarksChange(student.id,e.target.value)}/>,percentage,<span className={`result-entry-status ${statusKind}`} key={`status-${student.id}`}>{statusLabel}</span>];
        })}/>}
      </section>
    </>}
  </>;
}
function TeacherMyResults(){
  const [assessments,setAssessments]=useState([]);
  const [assessmentId,setAssessmentId]=useState('');
  const [classFilter,setClassFilter]=useState('');
  const [subjectFilter,setSubjectFilter]=useState('');
  const [data,setData]=useState(null);
  const [message,setMessage]=useState('');
  const [downloading,setDownloading]=useState(false);
  useEffect(()=>{
    let active=true;
    api.get('/assessments').then(r=>{if(active)setAssessments(r.data);}).catch(e=>{if(active)setMessage(appError(e));});
    return ()=>{active=false;};
  },[]);
  useEffect(()=>{
    if(!assessmentId){setData(null);return;}
    let active=true;
    setData(null);setMessage('');
    api.get(`/results/${assessmentId}`).then(r=>{if(active)setData(r.data);}).catch(e=>{if(active)setMessage(appError(e));});
    return ()=>{active=false;};
  },[assessmentId]);
  const classOptions=[...new Map(assessments.filter(item=>!subjectFilter||String(item.subject_id)===subjectFilter).map(item=>[String(item.class_id),{id:item.class_id,name:item.class_name}])).values()];
  const subjectOptions=[...new Map(assessments.filter(item=>!classFilter||String(item.class_id)===classFilter).map(item=>[String(item.subject_id),{id:item.subject_id,name:item.subject_name}])).values()];
  const filteredAssessments=assessments.filter(item=>
    (!classFilter||String(item.class_id)===classFilter)&&
    (!subjectFilter||String(item.subject_id)===subjectFilter)
  );
  const totalStudents=data?.students.length||0;
  const presentStudents=data?.students.filter(student=>Number(student.obtained_marks)>0).length||0;
  const absentStudents=totalStudents-presentStudents;
  const downloadResults=async()=>{
    if(!data||downloading)return;
    setMessage('');
    setDownloading(true);
    try{
      const response=await api.get(`/results/${data.assessment.id}/pdf`,{responseType:'blob'});
      const url=window.URL.createObjectURL(response.data);
      const anchor=document.createElement('a');
      anchor.href=url;
      anchor.download=resultPdfFileName(data.assessment);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(()=>window.URL.revokeObjectURL(url),1000);
    }catch(error){
      const responseData=error.response?.data;
      if(responseData instanceof Blob){
        const text=await responseData.text();
        try{setMessage(JSON.parse(text).message||appError(error));}
        catch{setMessage(text||appError(error));}
      }else setMessage(appError(error));
    }finally{setDownloading(false);}
  };
  return <>
    <div className="welcome-row"><div><span>Management</span><h1>My Results</h1><p>View marks for tests in your assigned classes</p></div>{data&&<button type="button" className="primary my-results-header-download" onClick={downloadResults} disabled={downloading}><Download size={17}/>{downloading?'Preparing PDF...':'Download PDF'}</button>}</div>
    {message&&<div className="alert error">{message}</div>}
    <div className="toolbar my-results-toolbar">
      <label><span>Class</span><select aria-label="Filter results by class" value={classFilter} onChange={e=>{setClassFilter(e.target.value);setAssessmentId('');}}><option value="">All classes</option>{classOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>Subject</span><select aria-label="Filter results by subject" value={subjectFilter} onChange={e=>{setSubjectFilter(e.target.value);setAssessmentId('');}}><option value="">All subjects</option>{subjectOptions.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label><span>Test</span><select aria-label="Select test" value={assessmentId} onChange={e=>setAssessmentId(e.target.value)}><option value="">Select test</option>{filteredAssessments.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    </div>
    {data&&<section className="panel">
      <div className="my-result-meta">
        <div className="my-result-meta-heading"><span>Assessment results</span><h3>{data.assessment.name}</h3></div>
        <div className="my-result-meta-details">
          <div><span>Class</span><strong>{data.assessment.class_name}</strong></div>
          <div><span>Subject</span><strong>{data.assessment.subject_name}</strong></div>
          <div><span>Exam date</span><strong>{data.assessment.examination_date?String(data.assessment.examination_date).slice(0,10):'Not scheduled'}</strong></div>
          <div><span>Total marks</span><strong>{data.assessment.total_marks}</strong></div>
        </div>
      </div>
      <div className="result-entry-summary my-result-attendance-summary">
        <div><span>Total students</span><strong>{totalStudents}</strong></div>
        <div><span>Present</span><strong>{presentStudents}</strong></div>
        <div><span>Absent</span><strong>{absentStudents}</strong></div>
      </div>
      <Table headers={['Roll','Student','Marks Obtained','Total Marks','Status']} rows={data.students.map(s=>[s.roll_number,s.name,s.obtained_marks??'—',data.assessment.total_marks,Number(s.obtained_marks)>0?'Present':'Absent'])}/>
    </section>}
  </>;
}
function Profile({user,onUserUpdated}){
  const isTeacher=user.role==='teacher';
  const [profile,setProfile]=useState({name:user.name,username:user.username,active:true});
  const [assignments,setAssignments]=useState({classes:[],subjects:[]});
  const [loading,setLoading]=useState(isTeacher);
  const [saving,setSaving]=useState(false);
  const [editing,setEditing]=useState(false);
  const [error,setError]=useState('');
  const [formError,setFormError]=useState('');
  const [success,setSuccess]=useState('');
  const [form,setForm]=useState({name:'',father_name:'',phone:'',email:'',address:''});
  useEffect(()=>{
    if(!isTeacher)return;
    let mounted=true;
    setLoading(true);
    api.get('/teacher/profile')
      .then(({data})=>{if(mounted)setProfile(data);})
      .catch(requestError=>{if(mounted)setError(appError(requestError));})
      .finally(()=>{if(mounted)setLoading(false);});
    api.get('/teacher/assignments')
      .then(({data})=>{if(mounted)setAssignments(data);})
      .catch(requestError=>{if(mounted)setError(appError(requestError));});
    return()=>{mounted=false;};
  },[isTeacher]);
  const openEditor=()=>{
    setForm({
      name:profile.name||'',
      father_name:profile.father_name||'',
      phone:profile.phone||'',
      email:profile.email||'',
      address:profile.address||''
    });
    setFormError('');
    setSuccess('');
    setEditing(true);
  };
  const saveProfile=async event=>{
    event.preventDefault();
    if(saving)return;
    setSaving(true);
    setFormError('');
    try{
      const {data}=await api.put('/teacher/profile',form);
      setProfile(data.profile);
      onUserUpdated({name:data.profile.name});
      setSuccess(data.message);
      setEditing(false);
    }catch(requestError){
      setFormError(appError(requestError));
    }finally{
      setSaving(false);
    }
  };
  const name=displayUserName(profile.name||user.name);
  const details=isTeacher?[
      ['Father / guardian name',profile.father_name],
      ['Phone',profile.phone],
      ['Email',profile.email],
      ['Address',profile.address]
    ]:[
      ['Role',user.role],
      ['Username',profile.username||user.username]
    ];
  return <>
    <div className="welcome-row">
      <div><span>Management</span><h1>My Profile</h1><p>Account information</p></div>
      {isTeacher&&<button type="button" className="primary" onClick={openEditor} disabled={loading}><Pencil size={17}/>Edit Profile</button>}
    </div>
    {error&&<div className="alert error">{error}</div>}
    {success&&<div className="alert success">{success}</div>}
    {loading?<section className="panel teacher-empty">Loading your profile...</section>:
      <section className="panel profile-card profile-details-card">
        <div className="profile-hero">
          <div className="profile-avatar">{name?.charAt(0)||'U'}</div>
          <div className="profile-hero-copy">
            <span className="profile-eyebrow">ACCOUNT PROFILE</span>
            <h2>{name}</h2>
            <p>{isTeacher?'Your profile and teaching assignments':'Account information'}</p>
          </div>
        </div>
        <div className="profile-section-heading">
          <div><h3>{isTeacher?'Personal information':'Account details'}</h3><p>{isTeacher?'Contact details associated with your account':'Your account sign-in information'}</p></div>
        </div>
        <div className="profile-details-grid">
          {details.map(([label,value])=><div key={label} className={`profile-detail-item${label==='Address'?' profile-address':''}`}><span>{label}</span><strong>{value||'—'}</strong></div>)}
        </div>
        {isTeacher&&<div className="profile-assignment-section">
          <div className="profile-section-heading">
            <div><h3>Assigned subjects and classes</h3><p>Subjects and classes assigned to your account</p></div>
            <span className="profile-assignment-count">{assignments.subjects.length} {assignments.subjects.length===1?'subject':'subjects'}</span>
          </div>
          {!assignments.subjects.length?<p>No subjects or classes are assigned.</p>:assignments.subjects.map(subject=>{
            const classNames=assignments.classes
              .filter(classItem=>(subject.classIds||[]).some(classId=>Number(classId)===Number(classItem.id)))
              .map(classItem=>`${classItem.name}${classItem.section?` - ${classItem.section}`:''}`);
            return <div className="profile-assignment-card" key={subject.id}>
              <div className="profile-assignment-summary">
                <div className="profile-subject-icon"><BookOpen size={18}/></div>
                <div className="profile-assignment-main"><span>Subject</span><strong>{subject.name}</strong></div>
              </div>
              <div className="profile-assignment-classes">
                <span className="profile-assignment-class-label">Class</span>
                <div className="profile-class-tags">
                  {classNames.length?classNames.map(className=><span className="profile-class-tag" key={className}><School size={13}/>{className}</span>):<span className="profile-no-classes">No active classes</span>}
                </div>
              </div>
            </div>;
          })}
        </div>}
      </section>}
    {editing&&<FormModal title="Edit My Profile" onClose={()=>setEditing(false)} onSubmit={saveProfile}>
      {formError&&<div className="alert error full-field">{formError}</div>}
      <label>Name<input value={form.name} onChange={event=>setForm(current=>({...current,name:event.target.value}))} maxLength={150} required/></label>
      <label>Father / guardian name<input value={form.father_name} onChange={event=>setForm(current=>({...current,father_name:event.target.value}))} maxLength={150}/></label>
      <label>Email<input type="email" value={form.email} onChange={event=>setForm(current=>({...current,email:event.target.value}))} maxLength={150} required/></label>
      <label>Phone<input value={form.phone} onChange={event=>setForm(current=>({...current,phone:event.target.value}))} maxLength={30}/></label>
      <label className="full-field">Address<input value={form.address} onChange={event=>setForm(current=>({...current,address:event.target.value}))} maxLength={1000}/></label>
    </FormModal>}
  </>;
}

function PageHeader({title,subtitle,action,onAction}){
  return <div className="welcome-row"><div><span>Management</span><h1>{title}</h1><p>{subtitle}</p></div>{action&&<button className="primary" onClick={onAction}><Plus size={17}/>{action}</button>}</div>;
}

export default App;
