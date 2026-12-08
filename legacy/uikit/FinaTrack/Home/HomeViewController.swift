//
//  HomeViewController.swift
//  FinaTrack
//
//  Created by Wyclef Tavasi on 16/06/2025.
//

import UIKit

//This is esentially the landing page, where users main details are displayed. The user accounts are found on this page.
class HomeViewController: UIViewController {
    //Outlets for welcome label, table view which contains account details, and total balance which is the sum of all account funds
    @IBOutlet weak var welcomeLabel: UILabel!
    @IBOutlet weak var tableView: UITableView!
    @IBOutlet weak var totalBalanceLabel: UILabel!
    
    
    override func viewDidLoad() {
        super.viewDidLoad()
        //Displays a welcome message
        welcomeLabel.text = "Welcome, Wyclef!"
        
        //These assign this specific view controller as the table view's delegate and data source
        tableView.delegate = self
        tableView.dataSource = self
        
        //Adds plus button to navbar
        navigationItem.rightBarButtonItem = UIBarButtonItem(barButtonSystemItem: .add, target: self, action: #selector(addAccountTapped))
        
        updateTotalBalance()
    }
    
    //Function that calculates and displays the balance of all available accounts
    func updateTotalBalance() {
        let total = AccountDataManager.shared.accounts.reduce(0) { $0 + $1.balance }
        totalBalanceLabel.text = "Total Balance: Kshs \(total)"
    }
    
    //Opens an alert to input a new account name and initial balance when the plus is tapped
    @objc func addAccountTapped() {
        let alert = UIAlertController(title: "Add New Account", message: "Enter account name and initial balance", preferredStyle: .alert)
        
        //Textfield for account name
        alert.addTextField { textField in
            textField.placeholder = "Account Name"
        }
        //Second textfield for accoount balance
        alert.addTextField { textField in
            textField.placeholder = "Initial Balance"
            textField.keyboardType = .decimalPad
        }
        //Action that then adds the new account
        let addAction = UIAlertAction(title: "Add", style: .default) { _ in
            guard let name = alert.textFields?[0].text, !name.isEmpty,
                  let balanceText = alert.textFields?[1].text, let balance = Double(balanceText) else {
                self.showAlert(message: "Please enter valid account details.")
                return
            }
            
            //Creates and adds the new account to the data manager
            let newAccount = Account(name: name, balance: balance)
            AccountDataManager.shared.accounts.append(newAccount)
            //The table view is then reloaded and updated
            self.tableView.reloadData()
            self.updateTotalBalance()
        }
        
        alert.addAction(addAction)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        present(alert, animated: true)
    }
}

extension HomeViewController: UITableViewDataSource, UITableViewDelegate {
    
    func tableView(_ tableView: UITableView, numberOfRowsInSection section: Int) -> Int {
        return AccountDataManager.shared.accounts.count
    }
    
    func tableView(_ tableView: UITableView, cellForRowAt indexPath: IndexPath) -> UITableViewCell {
        
        guard let cell = tableView.dequeueReusableCell(withIdentifier: "AccountCell", for: indexPath) as? AccountCell else {
            fatalError("Could not dequeue AccountCell")
        }
        
        let account = AccountDataManager.shared.accounts[indexPath.row]
        cell.configure(with: account)
        
        return cell
    }
    
    func tableView(_ tableView: UITableView, didSelectRowAt indexPath: IndexPath) {
        let storyboard = UIStoryboard(name: "Main", bundle: nil)
        if let detailVC = storyboard.instantiateViewController(withIdentifier: "AccountDetailViewController") as? AccountDetailViewController {
            detailVC.account = AccountDataManager.shared.accounts[indexPath.row]
            detailVC.delegate = self
            navigationController?.pushViewController(detailVC, animated: true)
        }
    }
    private func showAlert(message: String) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        present(alert, animated: true)
    }
}

extension HomeViewController: AccountDetailViewControllerDelegate {
    func didUpdateAccount() {
        tableView.reloadData()
        updateTotalBalance()
    }

    func didDeleteAccount() {
        tableView.reloadData()
        updateTotalBalance()
    }
}
